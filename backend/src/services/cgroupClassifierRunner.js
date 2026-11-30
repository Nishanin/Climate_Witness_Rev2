import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import child_process from 'node:child_process';
import { AppError } from '../middleware/errorHandler.js';

/**
 * Approved seven-state + operational classification lifecycle.
 * Respects Phase 3B.2.20 / W08 architecture specifications.
 */
export const ClassifierJobState = {
  QUEUED: 'QUEUED',
  ADMISSION_PENDING: 'ADMISSION_PENDING',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED_RETRYABLE: 'FAILED_RETRYABLE',
  FAILED_FINAL: 'FAILED_FINAL',
  CANCEL_REQUESTED: 'CANCEL_REQUESTED',
  TERMINATION_PENDING: 'TERMINATION_PENDING',
  WORKER_STOPPED: 'WORKER_STOPPED',
  CANCELLED: 'CANCELLED'
};

/**
 * Active states where classifier reader exclusion applies to GC.
 * GC must not claim an associated storage record while its classifier
 * is in any of these active or terminating states.
 */
export const ACTIVE_CLASSIFIER_STATES = new Set([
  ClassifierJobState.QUEUED,
  ClassifierJobState.ADMISSION_PENDING,
  ClassifierJobState.RUNNING,
  ClassifierJobState.CANCEL_REQUESTED,
  ClassifierJobState.TERMINATION_PENDING
]);

/**
 * Validates that a job identifier is safe for directory name derivation.
 * Strictly prevents path traversal, control characters, and injection.
 *
 * @param {string} jobId
 */
export function assertSafeJobId(jobId) {
  if (!jobId || typeof jobId !== 'string') {
    throw new AppError('INVALID_JOB_ID', 'jobId must be a non-empty string', 400);
  }
  if (jobId.includes('..') || jobId.includes('/') || jobId.includes('\\')) {
    throw new AppError('PATH_TRAVERSAL_DETECTED', 'jobId contains directory traversal navigation', 400);
  }
  if (jobId.length > 64) {
    throw new AppError('INVALID_JOB_ID', 'jobId exceeds maximum allowed length of 64 characters', 400);
  }
  if (!/^[a-zA-Z0-9_\-]+$/.test(jobId)) {
    throw new AppError('INVALID_JOB_ID', 'jobId must contain only alphanumeric characters, dashes, and underscores', 400);
  }
}

/**
 * Linux cgroup v2 execution wrapper for the Python image classification subprocess.
 * Enforces pre-execution admission, resource limits, startup gating, descendant containment,
 * and kernel-confirmed termination (populated 0) via cgroup.kill.
 */
export class CgroupClassifierRunner {
  /**
   * @param {object} [deps]
   * @param {string} [deps.cgroupRoot] Absolute root path of cgroup v2 mount (default: /sys/fs/cgroup)
   * @param {string} [deps.parentCgroupName] Service parent slice name (default: climora)
   * @param {string} [deps.parentCgroup] Absolute or relative path to parent slice
   * @param {string|number} [deps.memoryMax] Memory limit (default: '1G')
   * @param {string|number} [deps.pidsMax] Process count limit (default: '16')
   * @param {number} [deps.graceIntervalMs] Grace period before cgroup.kill in ms (default: 2000)
   * @param {number} [deps.killTimeoutMs] Timeout to confirm populated 0 in ms (default: 3000)
   * @param {number} [deps.pollIntervalMs] Polling interval for cgroup.events in ms (default: 50)
   * @param {number} [deps.maxRetries] Maximum retry attempts for retryable failures (default: 3)
   * @param {boolean} [deps.isLinux] Host platform override for testing (default: process.platform === 'linux')
   * @param {boolean} [deps.useStartupGate] Hold child behind synchronization gate until cgroup admission (default: true)
   * @param {string} [deps.pythonBinary] Python interpreter binary for startup gate (default: 'python3')
   * @param {object} [deps.fs] Filesystem module interface for dependency injection
   * @param {Function} [deps.spawn] Child process spawn function for dependency injection
   */
  constructor(deps = {}) {
    this.cgroupRoot = deps.cgroupRoot || process.env.CGROUP_ROOT || '/sys/fs/cgroup';
    if (deps.parentCgroup) {
      if (path.posix.isAbsolute(deps.parentCgroup) || path.isAbsolute(deps.parentCgroup)) {
        this.parentCgroupName = path.posix.relative(this.cgroupRoot, deps.parentCgroup) || 'climora';
      } else {
        this.parentCgroupName = deps.parentCgroup;
      }
    } else {
      this.parentCgroupName = deps.parentCgroupName || process.env.CGROUP_PARENT_NAME || 'climora';
    }

    this.memoryMax = deps.memoryMax || process.env.CGROUP_MEMORY_MAX || '1G';
    this.pidsMax = deps.pidsMax || process.env.CGROUP_PIDS_MAX || '16';
    this.graceIntervalMs = Number(deps.graceIntervalMs || process.env.CGROUP_GRACE_MS || 2000);
    this.killTimeoutMs = Number(deps.killTimeoutMs || process.env.CGROUP_KILL_TIMEOUT_MS || 3000);
    this.pollIntervalMs = Number(deps.pollIntervalMs || process.env.CGROUP_POLL_INTERVAL_MS || 50);
    this.maxRetries = Number(deps.maxRetries || 3);
    this.isLinux = deps.isLinux !== undefined ? deps.isLinux : process.platform === 'linux';
    this.useStartupGate = deps.useStartupGate !== undefined ? deps.useStartupGate : true;
    this.pythonBinary = deps.pythonBinary || process.env.PYTHON_BINARY || 'python3';

    this.fs = deps.fs || fs;
    this.spawn = deps.spawn || child_process.spawn;

    /** @type {Map<string, object>} */
    this.jobs = new Map();
  }

  /**
   * Verifies that cgroup v2 is mounted, memory/pids controllers are available,
   * and the configured parent cgroup slice is writable by the service.
   * Fails closed if any prerequisite is missing.
   *
   * @returns {boolean}
   */
  assertCgroupV2Available() {
    if (!this.isLinux) {
      throw new AppError(
        'CGROUP_V2_UNAVAILABLE',
        'cgroup v2 classifier runner requires a Linux host environment',
        500
      );
    }

    // 1. Verify cgroup v2 mount via cgroup.controllers
    const controllersPath = path.posix.join(this.cgroupRoot, 'cgroup.controllers');
    if (!this.fs.existsSync(controllersPath)) {
      throw new AppError(
        'CGROUP_V2_NOT_MOUNTED',
        `cgroup v2 controllers file not found at ${controllersPath}`,
        500
      );
    }

    let rootControllers = '';
    try {
      rootControllers = this.fs.readFileSync(controllersPath, 'utf8');
    } catch (err) {
      throw new AppError(
        'CGROUP_V2_ACCESS_ERROR',
        `Failed to read cgroup v2 controllers: ${err.message}`,
        500
      );
    }

    // 2. Verify approved controllers: memory and pids
    const requiredControllers = ['memory', 'pids'];
    for (const ctrl of requiredControllers) {
      if (!rootControllers.includes(ctrl)) {
        throw new AppError(
          'CGROUP_CONTROLLERS_MISSING',
          `Required cgroup v2 controller '${ctrl}' is not available in ${controllersPath}`,
          500
        );
      }
    }

    // 3. Verify parent cgroup slice exists and is writable
    const parentPath = path.posix.join(this.cgroupRoot, this.parentCgroupName);
    if (!this.fs.existsSync(parentPath)) {
      throw new AppError(
        'CGROUP_PARENT_MISSING',
        `Configured parent cgroup slice does not exist at ${parentPath}`,
        500
      );
    }

    try {
      const mode = (this.fs.constants && typeof this.fs.constants.W_OK === 'number') ? this.fs.constants.W_OK : 2;
      this.fs.accessSync(parentPath, mode);
    } catch (err) {
      throw new AppError(
        'CGROUP_PARENT_UNWRITABLE',
        `Configured parent cgroup slice ${parentPath} is not writable by current process: ${err.message}`,
        500
      );
    }

    return true;
  }

  /**
   * Registers a new classifier job in QUEUED state.
   *
   * @param {object} params
   * @param {string} [params.jobId]
   * @param {string|number} params.imageId
   * @param {string|number} [params.observationId]
   * @param {string} [params.command]
   * @param {string[]} [params.args]
   * @param {object} [params.metadata]
   * @returns {object} Job descriptor
   */
  createJob({ jobId = null, imageId, observationId = null, command = null, args = [], metadata = {} }) {
    if (!imageId) {
      throw new AppError('VALIDATION_ERROR', 'imageId is required to create classifier job', 400);
    }

    const id = jobId || crypto.randomUUID();
    assertSafeJobId(id);

    if (this.jobs.has(id)) {
      throw new AppError('JOB_ALREADY_EXISTS', `Job with ID '${id}' already exists`, 409);
    }

    const job = {
      id,
      imageId: String(imageId),
      observationId: observationId ? String(observationId) : null,
      command,
      args: Array.isArray(args) ? args : [],
      state: ClassifierJobState.QUEUED,
      attempts: 0,
      maxRetries: this.maxRetries,
      cgroupPath: null,
      pid: null,
      process: null,
      result: null,
      error: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      metadata
    };

    this.jobs.set(id, job);
    return job;
  }

  /**
   * Helper checking whether cgroup.events reports populated 0.
   *
   * @param {string} cgroupPath
   * @returns {boolean}
   */
  _isPopulatedZero(cgroupPath) {
    if (!cgroupPath || !this.fs.existsSync(cgroupPath)) return true;
    const eventsFile = path.posix.join(cgroupPath, 'cgroup.events');
    if (!this.fs.existsSync(eventsFile)) return true;
    try {
      const content = this.fs.readFileSync(eventsFile, 'utf8');
      const match = content.match(/populated\s+(\d+)/);
      return match ? match[1] === '0' : false;
    } catch {
      return !this.fs.existsSync(eventsFile);
    }
  }

  /**
   * Polls cgroup.events until populated 0 is reported or timeout elapses.
   *
   * @param {string} cgroupPath
   * @param {number} timeoutMs
   * @returns {Promise<boolean>} True if populated 0 was confirmed
   */
  async _waitForPopulatedZero(cgroupPath, timeoutMs) {
    const start = Date.now();
    const eventsFile = path.posix.join(cgroupPath, 'cgroup.events');

    while (Date.now() - start < timeoutMs) {
      if (!this.fs.existsSync(eventsFile)) {
        return true;
      }

      try {
        const content = this.fs.readFileSync(eventsFile, 'utf8');
        const match = content.match(/populated\s+(\d+)/);
        if (match && match[1] === '0') {
          return true;
        }
      } catch {
        if (!this.fs.existsSync(eventsFile)) return true;
      }

      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }

    // Final check
    return this._isPopulatedZero(cgroupPath);
  }

  /**
   * Guaranteed descendant termination and cleanup helper:
   * 1. Checks if cgroup is populated.
   * 2. If populated, sweeps via cgroup.kill.
   * 3. Polls cgroup.events for populated 0 up to timeoutMs.
   * 4. If populated 0 is NOT reached: FAIL CLOSED (never rmdir while populated).
   * 5. When populated 0 is verified: removes cgroup slice via rmdirSync.
   *
   * @param {string} cgroupPath
   * @param {number} [timeoutMs]
   * @returns {Promise<boolean>}
   */
  async _ensureCgroupTerminatedAndCleaned(cgroupPath, timeoutMs = this.killTimeoutMs) {
    if (!cgroupPath || !this.fs.existsSync(cgroupPath)) {
      return true;
    }

    let isZero = this._isPopulatedZero(cgroupPath);

    if (!isZero) {
      const killFile = path.posix.join(cgroupPath, 'cgroup.kill');
      try {
        this.fs.writeFileSync(killFile, '1');
      } catch (err) {
        // If write fails due to process exit race, continue to verify populated 0
      }
      isZero = await this._waitForPopulatedZero(cgroupPath, timeoutMs);
    }

    if (!isZero) {
      throw new AppError(
        'CGROUP_TERMINATION_UNCONFIRMED',
        `Failed to confirm populated 0 in ${cgroupPath} within ${timeoutMs}ms. Descendant processes remain alive.`,
        500
      );
    }

    try {
      this.fs.rmdirSync(cgroupPath);
    } catch (err) {
      throw new AppError(
        'CGROUP_CLEANUP_FAILED',
        `Cgroup is confirmed unpopulated (populated 0) but removal failed for ${cgroupPath}: ${err.message}`,
        500
      );
    }

    return true;
  }

  /**
   * Pre-execution admission, resource limit configuration, gated spawn,
   * and cgroup PID enrollment.
   *
   * Guarantees:
   * - Old/retry cgroup is cleaned before new execution starts.
   * - Resource limits are active before child PID is admitted.
   * - Child process is held behind a startup gate until PID enrollment
   *   is confirmed by kernel readback.
   * - Fails closed on any error: child is terminated with SIGKILL before return.
   *
   * @param {string} jobId
   * @param {string} [command] Executable binary
   * @param {string[]} [args=[]] Command-line arguments
   * @param {object} [spawnOptions={}] Child process spawn options
   * @returns {Promise<{ job: object, child: import('node:child_process').ChildProcess, jobCgroupPath: string }>}
   */
  async admitAndSpawn(jobId, command, args, spawnOptions = {}) {
    assertSafeJobId(jobId);

    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND', `Classifier job '${jobId}' not found`, 404);
    }

    if (job.state !== ClassifierJobState.QUEUED && job.state !== ClassifierJobState.FAILED_RETRYABLE) {
      throw new AppError('INVALID_JOB_STATE', `Cannot admit job in state '${job.state}'`, 409);
    }

    job.state = ClassifierJobState.ADMISSION_PENDING;
    job.updatedAt = Date.now();

    // Verify cgroup v2 hierarchy and parent writability
    this.assertCgroupV2Available();

    const cgroupDirName = `job-${job.id}`;
    const jobCgroupPath = path.posix.join(this.cgroupRoot, this.parentCgroupName, cgroupDirName);
    job.cgroupPath = jobCgroupPath;

    // Ensure any cgroup from a prior failed attempt is cleanly swept and removed
    if (this.fs.existsSync(jobCgroupPath)) {
      await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath);
    }

    // 1. Create unique per-job cgroup slice
    try {
      if (!this.fs.existsSync(jobCgroupPath)) {
        this.fs.mkdirSync(jobCgroupPath, { recursive: true, mode: 0o755 });
      }
    } catch (err) {
      job.state = ClassifierJobState.FAILED_FINAL;
      job.error = `Cgroup creation failed: ${err.message}`;
      job.updatedAt = Date.now();
      throw new AppError('CGROUP_CREATION_FAILED', `Failed to create cgroup directory ${jobCgroupPath}: ${err.message}`, 500);
    }

    // 2. Configure approved resource limits before process admission
    try {
      this.fs.writeFileSync(path.posix.join(jobCgroupPath, 'memory.max'), String(this.memoryMax));
      this.fs.writeFileSync(path.posix.join(jobCgroupPath, 'pids.max'), String(this.pidsMax));
    } catch (err) {
      await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath).catch(() => {});
      job.state = ClassifierJobState.FAILED_FINAL;
      job.error = `Limit configuration failed: ${err.message}`;
      job.updatedAt = Date.now();
      throw new AppError('CGROUP_LIMIT_CONFIGURATION_FAILED', `Failed to configure resource limits in ${jobCgroupPath}: ${err.message}`, 500);
    }

    const execCommand = command || job.command;
    const execArgs = args || job.args || [];

    // 3. Spawn child process behind startup gate
    let child = null;
    let spawnCmd = execCommand;
    let spawnArgs = execArgs;

    const useGate = spawnOptions.useStartupGate !== undefined ? spawnOptions.useStartupGate : this.useStartupGate;

    let childStdio = spawnOptions.stdio || ['pipe', 'pipe', 'pipe'];
    if (useGate) {
      spawnCmd = this.pythonBinary;
      spawnArgs = [
        '-c',
        'import os, sys; os.read(3, 1); os.close(3); os.execvp(sys.argv[1], sys.argv[1:])',
        execCommand,
        ...execArgs
      ];
      childStdio = [
        Array.isArray(childStdio) ? (childStdio[0] ?? 'pipe') : 'pipe',
        Array.isArray(childStdio) ? (childStdio[1] ?? 'pipe') : 'pipe',
        Array.isArray(childStdio) ? (childStdio[2] ?? 'pipe') : 'pipe',
        'pipe' // fd 3: synchronization gate pipe
      ];
    }

    try {
      child = this.spawn(spawnCmd, spawnArgs, {
        ...spawnOptions,
        stdio: childStdio,
        detached: false,
        shell: false
      });
    } catch (err) {
      await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath).catch(() => {});
      job.state = ClassifierJobState.FAILED_FINAL;
      job.error = `Process spawn failed: ${err.message}`;
      job.updatedAt = Date.now();
      throw new AppError('CGROUP_SPAWN_FAILED', `Failed to spawn classifier process: ${err.message}`, 500);
    }

    if (!child || !child.pid) {
      await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath).catch(() => {});
      job.state = ClassifierJobState.FAILED_FINAL;
      job.error = 'Spawned process returned no PID';
      job.updatedAt = Date.now();
      throw new AppError('CGROUP_SPAWN_FAILED', 'Spawned classifier process has no valid PID', 500);
    }

    job.pid = child.pid;
    job.process = child;

    // 4. Enroll PID into cgroup.procs immediately and verify readback
    const procsPath = path.posix.join(jobCgroupPath, 'cgroup.procs');
    try {
      this.fs.writeFileSync(procsPath, String(child.pid));
      const procsContent = this.fs.readFileSync(procsPath, 'utf8');
      if (!procsContent.includes(String(child.pid))) {
        throw new Error(`PID ${child.pid} missing from ${procsPath} after enrollment write`);
      }
    } catch (err) {
      // ADMISSION FAILURE: FAIL CLOSED!
      // Terminate gated child immediately with SIGKILL while it is still blocked at gate
      try {
        child.kill('SIGKILL');
      } catch {}

      if (child.stdio && child.stdio[3] && typeof child.stdio[3].destroy === 'function') {
        try { child.stdio[3].destroy(); } catch {}
      }

      await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath).catch(() => {});

      job.state = ClassifierJobState.FAILED_FINAL;
      job.error = `PID enrollment failed: ${err.message}`;
      job.updatedAt = Date.now();
      throw new AppError('CGROUP_ADMISSION_FAILED', `Failed to enroll PID ${child.pid} into cgroup: ${err.message}`, 500);
    }

    // 5. Release startup gate now that child PID is confirmed enrolled in cgroup
    if (useGate) {
      const gateStream = (child.stdio && child.stdio[3]) ? child.stdio[3] : child.stdin;
      if (gateStream && typeof gateStream.write === 'function') {
        try {
          gateStream.write(Buffer.from([1]));
          if (typeof gateStream.end === 'function') {
            gateStream.end();
          }
        } catch (gateErr) {
          try { child.kill('SIGKILL'); } catch {}
          await this._ensureCgroupTerminatedAndCleaned(jobCgroupPath).catch(() => {});
          job.state = ClassifierJobState.FAILED_FINAL;
          job.error = `Gate release failed: ${gateErr.message}`;
          job.updatedAt = Date.now();
          throw new AppError('CGROUP_ADMISSION_FAILED', `Failed to release child startup gate: ${gateErr.message}`, 500);
        }
      }
    }

    job.state = ClassifierJobState.RUNNING;
    job.updatedAt = Date.now();

    return { job, child, jobCgroupPath };
  }

  /**
   * Executes the full cgroup v2 termination sequence:
   * 1. Send SIGTERM to direct process.
   * 2. Wait up to graceIntervalMs.
   * 3. Sweep all surviving descendants via cgroup.kill.
   * 4. Poll cgroup.events for populated 0.
   * 5. Transition to WORKER_STOPPED and remove cgroup slice.
   *
   * @param {string} jobId
   * @param {string} [reason='cancellation']
   * @returns {Promise<{ stopped: boolean, confirmedPopulatedZero: boolean, state: string }>}
   */
  async terminateJob(jobId, reason = 'cancellation') {
    assertSafeJobId(jobId);

    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND', `Classifier job '${jobId}' not found`, 404);
    }

    if (job.state === ClassifierJobState.WORKER_STOPPED || job.state === ClassifierJobState.CANCELLED) {
      return { stopped: true, confirmedPopulatedZero: true, state: job.state };
    }

    job.state = ClassifierJobState.TERMINATION_PENDING;
    job.updatedAt = Date.now();

    const cgroupPath = job.cgroupPath;

    // 1. Request graceful termination with SIGTERM
    if (job.process && typeof job.process.kill === 'function') {
      try {
        job.process.kill('SIGTERM');
      } catch {}
    }

    // 2. Allow configured grace interval while monitoring cgroup.events
    let isZero = false;
    if (cgroupPath && this.fs.existsSync(cgroupPath)) {
      isZero = await this._waitForPopulatedZero(cgroupPath, this.graceIntervalMs);
    }

    // 3. Sweep all surviving processes via cgroup.kill, verify populated 0, and remove directory
    if (cgroupPath && this.fs.existsSync(cgroupPath)) {
      await this._ensureCgroupTerminatedAndCleaned(cgroupPath, this.killTimeoutMs);
    }

    // Kernel confirmed populated 0: report WORKER_STOPPED
    job.state = ClassifierJobState.WORKER_STOPPED;
    job.updatedAt = Date.now();

    job.state = ClassifierJobState.CANCELLED;
    job.updatedAt = Date.now();

    return {
      stopped: true,
      confirmedPopulatedZero: true,
      state: ClassifierJobState.CANCELLED
    };
  }

  /**
   * Commits an inference result, fencing against stale or cancelled executions.
   * Ensures cgroup is confirmed unpopulated and removed.
   *
   * @param {string} jobId
   * @param {object} result
   * @returns {Promise<object>} Finalized job summary
   */
  async commitResult(jobId, result) {
    assertSafeJobId(jobId);

    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND', `Classifier job '${jobId}' not found`, 404);
    }

    // FENCING: Stale classifier result rejected if job is no longer in RUNNING state
    if (job.state !== ClassifierJobState.RUNNING) {
      throw new AppError(
        'STALE_CLASSIFIER_EXECUTION',
        `Cannot commit classifier result for job '${jobId}'. Current job state is '${job.state}'.`,
        409
      );
    }

    // Ensure cgroup has zero surviving background descendants and is cleanly unlinked
    if (job.cgroupPath && this.fs.existsSync(job.cgroupPath)) {
      await this._ensureCgroupTerminatedAndCleaned(job.cgroupPath);
    }

    job.state = ClassifierJobState.SUCCEEDED;
    job.result = result;
    job.updatedAt = Date.now();

    return {
      jobId,
      state: ClassifierJobState.SUCCEEDED,
      result
    };
  }

  /**
   * Handles an inference or process failure, enforcing the 3-attempt retry policy.
   * Sweeps any remaining processes and confirms populated 0 before state update.
   *
   * @param {string} jobId
   * @param {Error|any} error
   * @param {boolean} [isRetryable=true]
   * @returns {Promise<object>} Updated job
   */
  async handleJobFailure(jobId, error, isRetryable = true) {
    assertSafeJobId(jobId);

    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND', `Classifier job '${jobId}' not found`, 404);
    }

    // Do not overwrite cancelled, stopped, or succeeded terminal states
    if (
      job.state === ClassifierJobState.CANCEL_REQUESTED ||
      job.state === ClassifierJobState.TERMINATION_PENDING ||
      job.state === ClassifierJobState.WORKER_STOPPED ||
      job.state === ClassifierJobState.CANCELLED ||
      job.state === ClassifierJobState.SUCCEEDED
    ) {
      return job;
    }

    // Clean up any remaining processes from this failure attempt before state transition
    if (job.cgroupPath && this.fs.existsSync(job.cgroupPath)) {
      await this._ensureCgroupTerminatedAndCleaned(job.cgroupPath);
    }

    job.attempts += 1;
    job.error = error?.message || String(error);
    job.updatedAt = Date.now();

    if (isRetryable && job.attempts < job.maxRetries) {
      job.state = ClassifierJobState.FAILED_RETRYABLE;
    } else {
      job.state = ClassifierJobState.FAILED_FINAL;
    }

    return job;
  }

  /**
   * PROCESS-LOCAL GC READER-EXCLUSION OBSERVATION:
   *
   * NOTE ON CROSS-PROCESS SCOPE:
   * This method observes process-local in-memory job state only.
   * In a multi-process architecture or following runner restart, W09
   * (Single-Writer Storage Coordinator) CANNOT rely on this in-memory Map alone.
   *
   * W09 CONTRACT REQUIREMENTS:
   * 1. Durable Database State: W09 must query `image_classifications` where
   *    `image_id = $1` and `status IN ('queued', 'processing', 'cancel_requested')`.
   * 2. Runner Coordination: When co-located or via IPC, W09 checks `isReaderActive(imageId)`.
   * 3. Fail-Closed on Unknown: If classifier state is unknown, unreachable, or unconfirmed,
   *    W09 MUST FAIL CLOSED: assume an active reader exists and abort physical deletion.
   *
   * @param {string|number} imageId
   * @returns {boolean}
   */
  isReaderActive(imageId) {
    if (!imageId) return false;
    const target = String(imageId);
    for (const job of this.jobs.values()) {
      if (job.imageId === target && ACTIVE_CLASSIFIER_STATES.has(job.state)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Retrieves all currently active jobs for an image from process-local state.
   *
   * @param {string|number} imageId
   * @returns {object[]}
   */
  getActiveJobsForImage(imageId) {
    if (!imageId) return [];
    const target = String(imageId);
    const active = [];
    for (const job of this.jobs.values()) {
      if (job.imageId === target && ACTIVE_CLASSIFIER_STATES.has(job.state)) {
        active.push(job);
      }
    }
    return active;
  }

  /**
   * Requests cancellation and terminates all active classifier jobs for an image.
   * Used when parent observation is redacted.
   *
   * @param {string|number} imageId
   * @param {string} [reason='observation_redacted']
   * @returns {Promise<object[]>}
   */
  async requestCancellationForImage(imageId, reason = 'observation_redacted') {
    const activeJobs = this.getActiveJobsForImage(imageId);
    const results = [];
    for (const job of activeJobs) {
      job.state = ClassifierJobState.CANCEL_REQUESTED;
      job.updatedAt = Date.now();
      const termRes = await this.terminateJob(job.id, reason);
      results.push({ jobId: job.id, ...termRes });
    }
    return results;
  }
}

export const cgroupClassifierRunner = new CgroupClassifierRunner();
export default cgroupClassifierRunner;
