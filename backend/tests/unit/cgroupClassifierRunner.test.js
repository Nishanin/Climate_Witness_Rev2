import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  CgroupClassifierRunner,
  ClassifierJobState,
  assertSafeJobId
} from '../../src/services/cgroupClassifierRunner.js';

describe('W08 cgroup v2 Classifier Runner Unit Tests', () => {
  let runner;
  let mockFs;
  let mockChild;

  function createMockFs() {
    const files = new Map([
      ['/sys/fs/cgroup/cgroup.controllers', 'cpuset cpu io memory hugetlb pids rdma\n'],
      ['/sys/fs/cgroup/cgroup.subtree_control', 'cpu memory pids\n'],
      ['/sys/fs/cgroup/climora', 'DIR'],
      ['/sys/fs/cgroup/climora/cgroup.controllers', 'cpu memory pids\n'],
      ['/sys/fs/cgroup/climora/cgroup.subtree_control', 'memory pids\n']
    ]);
    const dirs = new Set(['/sys/fs/cgroup', '/sys/fs/cgroup/climora']);

    return {
      files,
      dirs,
      constants: { W_OK: 2 },
      existsSync(p) {
        return files.has(p) || dirs.has(p);
      },
      readFileSync(p) {
        if (!files.has(p)) {
          const err = new Error(`ENOENT: no such file or directory, open '${p}'`);
          err.code = 'ENOENT';
          throw err;
        }
        return files.get(p);
      },
      writeFileSync(p, data) {
        files.set(p, String(data));
      },
      mkdirSync(p) {
        dirs.add(p);
      },
      rmdirSync(p) {
        if (!dirs.has(p)) {
          const err = new Error(`ENOENT: no such file or directory, rmdir '${p}'`);
          err.code = 'ENOENT';
          throw err;
        }
        dirs.delete(p);
      },
      accessSync(p) {
        if (!dirs.has(p) && !files.has(p)) {
          const err = new Error(`ENOENT: no such file or directory, access '${p}'`);
          err.code = 'ENOENT';
          throw err;
        }
      }
    };
  }

  function createMockChild(pid = 4321) {
    const ee = new EventEmitter();
    ee.pid = pid;
    ee.killSignals = [];
    ee.kill = (sig) => {
      ee.killSignals.push(sig);
      return true;
    };
    const gateStream = {
      writes: [],
      write(chunk) { this.writes.push(chunk); },
      end() { this.ended = true; },
      destroy() { this.destroyed = true; }
    };
    ee.stdio = [null, null, null, gateStream];
    return ee;
  }

  beforeEach(() => {
    mockFs = createMockFs();
    mockChild = createMockChild();
    runner = new CgroupClassifierRunner({
      cgroupRoot: '/sys/fs/cgroup',
      parentCgroupName: 'climora',
      isLinux: true,
      fs: mockFs,
      spawn: () => mockChild,
      graceIntervalMs: 50,
      killTimeoutMs: 150,
      pollIntervalMs: 10
    });
  });

  // Scenario 1: Successful cgroup v2 detection and admission
  it('Scenario 1: Successful cgroup v2 detection and admission', async () => {
    const job = runner.createJob({ imageId: 101 });
    assert.equal(job.state, ClassifierJobState.QUEUED);

    const { child, jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    assert.equal(job.state, ClassifierJobState.RUNNING);
    assert.equal(child.pid, 4321);
    assert(mockFs.dirs.has(jobCgroupPath), 'Job cgroup directory created');
    assert.equal(mockFs.files.get(`${jobCgroupPath}/memory.max`), '1G');
    assert.equal(mockFs.files.get(`${jobCgroupPath}/pids.max`), '16');
    assert.equal(mockFs.files.get(`${jobCgroupPath}/cgroup.procs`), '4321');
    assert.equal(mockChild.stdio[3].writes.length, 1, 'Startup gate released upon verified enrollment');
  });

  // Scenario 2: Missing cgroup v2 mount
  it('Scenario 2: Missing cgroup v2 mount fails closed with CGROUP_V2_NOT_MOUNTED', () => {
    mockFs.files.delete('/sys/fs/cgroup/cgroup.controllers');
    assert.throws(
      () => runner.assertCgroupV2Available(),
      (err) => err.code === 'CGROUP_V2_NOT_MOUNTED' && err.statusCode === 500
    );
  });

  // Scenario 3: Missing or unwritable parent cgroup
  it('Scenario 3: Missing or unwritable parent cgroup fails closed', () => {
    mockFs.dirs.delete('/sys/fs/cgroup/climora');
    mockFs.files.delete('/sys/fs/cgroup/climora');
    assert.throws(
      () => runner.assertCgroupV2Available(),
      (err) => err.code === 'CGROUP_PARENT_MISSING' && err.statusCode === 500
    );

    mockFs.dirs.add('/sys/fs/cgroup/climora');
    mockFs.accessSync = () => {
      const err = new Error('EACCES: permission denied');
      err.code = 'EACCES';
      throw err;
    };
    assert.throws(
      () => runner.assertCgroupV2Available(),
      (err) => err.code === 'CGROUP_PARENT_UNWRITABLE' && err.statusCode === 500
    );
  });

  // Scenario 4: Missing required controllers
  it('Scenario 4: Missing required controllers (memory or pids) fails closed', () => {
    mockFs.files.set('/sys/fs/cgroup/cgroup.controllers', 'cpuset cpu io\n');
    assert.throws(
      () => runner.assertCgroupV2Available(),
      (err) => err.code === 'CGROUP_CONTROLLERS_MISSING' && err.statusCode === 500
    );
  });

  // Scenario 5: Resource limit configuration failure
  it('Scenario 5: Resource limit configuration failure cleans up and fails closed', async () => {
    const job = runner.createJob({ imageId: 102 });
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('memory.max')) {
        throw new Error('EIO: write error setting memory limit');
      }
      originalWrite(p, data);
    };

    await assert.rejects(
      () => runner.admitAndSpawn(job.id, 'python3', ['inference.py']),
      (err) => err.code === 'CGROUP_LIMIT_CONFIGURATION_FAILED' && err.statusCode === 500
    );

    assert.equal(job.state, ClassifierJobState.FAILED_FINAL);
    assert(!mockFs.dirs.has(job.cgroupPath), 'Cgroup directory cleaned up on failure');
  });

  // Scenario 6: Child spawn failure
  it('Scenario 6: Child spawn failure cleans up cgroup and transitions to FAILED_FINAL', async () => {
    const job = runner.createJob({ imageId: 103 });
    runner.spawn = () => {
      throw new Error('ENOENT: python3 binary not found');
    };

    await assert.rejects(
      () => runner.admitAndSpawn(job.id, 'python3', ['inference.py']),
      (err) => err.code === 'CGROUP_SPAWN_FAILED' && err.statusCode === 500
    );
    assert.equal(job.state, ClassifierJobState.FAILED_FINAL);
    assert(!mockFs.dirs.has(job.cgroupPath), 'Cgroup directory unlinked');
  });

  // Scenario 7: PID enrollment failure
  it('Scenario 7: PID enrollment failure kills child and fails closed with CGROUP_ADMISSION_FAILED', async () => {
    const job = runner.createJob({ imageId: 104 });
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.procs')) {
        throw new Error('EACCES: permission denied writing procs');
      }
      originalWrite(p, data);
    };

    await assert.rejects(
      () => runner.admitAndSpawn(job.id, 'python3', ['inference.py']),
      (err) => err.code === 'CGROUP_ADMISSION_FAILED' && err.statusCode === 500
    );
    assert(mockChild.killSignals.includes('SIGKILL'), 'Child process was terminated with SIGKILL');
    assert.equal(job.state, ClassifierJobState.FAILED_FINAL);
    assert(!mockFs.dirs.has(job.cgroupPath), 'Cgroup directory unlinked');
    assert.equal(mockChild.stdio[3].writes.length, 0, 'Gate was NEVER released');
  });

  // Scenario 8: Admission failure prevents unrestricted classifier execution
  it('Scenario 8: Admission failure prevents unrestricted execution (child is terminated before return)', async () => {
    const job = runner.createJob({ imageId: 105 });
    // Simulate readback verification failure
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.procs')) {
        originalWrite(p, '9999'); // wrong pid
        return;
      }
      originalWrite(p, data);
    };

    await assert.rejects(
      () => runner.admitAndSpawn(job.id, 'python3', ['inference.py']),
      (err) => err.code === 'CGROUP_ADMISSION_FAILED'
    );
    assert(mockChild.killSignals.includes('SIGKILL'), 'Child process was terminated with SIGKILL');
    assert.equal(mockChild.stdio[3].writes.length, 0, 'Startup gate was never opened');
  });

  // Scenario 9: Successful classifier completion
  it('Scenario 9: Successful classifier completion commits result and cleans up cgroup', async () => {
    const job = runner.createJob({ imageId: 106 });
    await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    assert.equal(job.state, ClassifierJobState.RUNNING);

    const inferenceResult = { predicted_class: 'flood_severe', confidence: 0.94 };
    const committed = await runner.commitResult(job.id, inferenceResult);

    assert.equal(committed.state, ClassifierJobState.SUCCEEDED);
    assert.equal(job.state, ClassifierJobState.SUCCEEDED);
    assert.deepEqual(job.result, inferenceResult);
    assert(!mockFs.dirs.has(job.cgroupPath), 'Cgroup removed on success');
  });

  // Scenario 10: Retryable failure and retry exhaustion
  it('Scenario 10: Enforces max 3 retries (FAILED_RETRYABLE -> FAILED_FINAL)', async () => {
    const job = runner.createJob({ imageId: 107 });

    // Attempt 1
    await runner.handleJobFailure(job.id, new Error('transient timeout 1'), true);
    assert.equal(job.attempts, 1);
    assert.equal(job.state, ClassifierJobState.FAILED_RETRYABLE);

    // Attempt 2
    await runner.handleJobFailure(job.id, new Error('transient timeout 2'), true);
    assert.equal(job.attempts, 2);
    assert.equal(job.state, ClassifierJobState.FAILED_RETRYABLE);

    // Attempt 3: Exhaustion
    await runner.handleJobFailure(job.id, new Error('transient timeout 3'), true);
    assert.equal(job.attempts, 3);
    assert.equal(job.state, ClassifierJobState.FAILED_FINAL);

    // Non-retryable failure transitions directly to FAILED_FINAL
    const job2 = runner.createJob({ imageId: 108 });
    await runner.handleJobFailure(job2.id, new Error('fatal corrupt model'), false);
    assert.equal(job2.state, ClassifierJobState.FAILED_FINAL);
  });

  // Scenario 11: Cancellation during active inference
  it('Scenario 11: Cancellation during active inference executes SIGTERM and confirms populated 0', async () => {
    const job = runner.createJob({ imageId: 109 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\nfrozen 0\n');

    const termRes = await runner.terminateJob(job.id, 'user_cancellation');
    assert.equal(termRes.stopped, true);
    assert.equal(termRes.confirmedPopulatedZero, true);
    assert.equal(termRes.state, ClassifierJobState.CANCELLED);
    assert.equal(job.state, ClassifierJobState.CANCELLED);
    assert(mockChild.killSignals.includes('SIGTERM'), 'SIGTERM dispatched');
    assert(!mockFs.dirs.has(jobCgroupPath), 'Cgroup slice unlinked');
  });

  // Scenario 12: Redaction racing with inference completion
  it('Scenario 12: Redaction racing with inference completion fences commit with 409', async () => {
    const job = runner.createJob({ imageId: 110 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');

    // Observation redaction requests cancellation
    await runner.requestCancellationForImage(110, 'observation_redacted');
    assert.equal(job.state, ClassifierJobState.CANCELLED);

    // Late inference completion attempts commit
    await assert.rejects(
      () => runner.commitResult(job.id, { predicted_class: 'flood' }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 13: SIGTERM followed by cgroup.kill
  it('Scenario 13: SIGTERM followed by cgroup.kill when grace period expires with populated 1', async () => {
    const job = runner.createJob({ imageId: 111 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Initially populated 1 during grace period
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let killWritten = false;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        killWritten = true;
        // Kernel terminates descendants -> populated becomes 0
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    const termRes = await runner.terminateJob(job.id);
    assert(killWritten, 'cgroup.kill was written after grace interval');
    assert.equal(termRes.confirmedPopulatedZero, true);
    assert.equal(job.state, ClassifierJobState.CANCELLED);
  });

  // Scenario 14: populated 0 confirmation
  it('Scenario 14: Polling confirms populated 0 before declaring worker stopped', async () => {
    const job = runner.createJob({ imageId: 112 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Transition from populated 1 to populated 0 after 20ms
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');
    setTimeout(() => {
      mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
    }, 20);

    const termRes = await runner.terminateJob(job.id);
    assert.equal(termRes.confirmedPopulatedZero, true);
    assert.equal(termRes.stopped, true);
  });

  // Scenario 15: Child exits while a descendant remains alive
  it('Scenario 15: Direct child exit while descendant remains alive (populated 1) forces cgroup.kill', async () => {
    const job = runner.createJob({ imageId: 113 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Direct child PID exits, but cgroup remains populated due to descendant worker
    mockChild.exitCode = 0;
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let cgroupKillInvoked = false;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        cgroupKillInvoked = true;
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    await runner.terminateJob(job.id);
    assert(cgroupKillInvoked, 'cgroup.kill must be dispatched when descendants keep cgroup populated');
    assert.equal(job.state, ClassifierJobState.CANCELLED);
  });

  // Scenario 16: Termination timeout or missing populated 0 fails closed
  it('Scenario 16: Failure to reach populated 0 fails closed with CGROUP_TERMINATION_UNCONFIRMED', async () => {
    const job = runner.createJob({ imageId: 114 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Kernel refuses to yield populated 0 (e.g. unkillable D-state process)
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    await assert.rejects(
      () => runner.terminateJob(job.id),
      (err) => err.code === 'CGROUP_TERMINATION_UNCONFIRMED' && err.statusCode === 500
    );

    // Job state must NOT be WORKER_STOPPED
    assert.notEqual(job.state, ClassifierJobState.WORKER_STOPPED);
    assert(mockFs.dirs.has(jobCgroupPath), 'Cgroup directory MUST NOT be removed while processes remain');
  });

  // Scenario 17: Cgroup cleanup failure
  it('Scenario 17: Cgroup removal failure throws CGROUP_CLEANUP_FAILED', async () => {
    const job = runner.createJob({ imageId: 115 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');

    mockFs.rmdirSync = () => {
      throw new Error('EBUSY: Device or resource busy');
    };

    await assert.rejects(
      () => runner.terminateJob(job.id),
      (err) => err.code === 'CGROUP_CLEANUP_FAILED' && err.statusCode === 500
    );
  });

  // Scenario 18: Stale classifier result rejected after cancellation
  it('Scenario 18: Stale result commit rejected after cancellation', async () => {
    const job = runner.createJob({ imageId: 116 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');

    await runner.terminateJob(job.id);
    assert.equal(job.state, ClassifierJobState.CANCELLED);

    await assert.rejects(
      () => runner.commitResult(job.id, { predicted_class: 'flood' }),
      (err) => err.code === 'STALE_CLASSIFIER_EXECUTION' && err.statusCode === 409
    );
  });

  // Scenario 19: No false WORKER_STOPPED state
  it('Scenario 19: Guaranteed: WORKER_STOPPED is never reported without populated 0', async () => {
    const job = runner.createJob({ imageId: 117 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    try {
      await runner.terminateJob(job.id);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.equal(err.code, 'CGROUP_TERMINATION_UNCONFIRMED');
      assert.notEqual(job.state, ClassifierJobState.WORKER_STOPPED);
    }
  });

  // Scenario 20: No cgroup removal while processes remain
  it('Scenario 20: Guaranteed: rmdir is never called while cgroup is populated', async () => {
    const job = runner.createJob({ imageId: 118 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let rmdirCalled = false;
    const originalRmdir = mockFs.rmdirSync.bind(mockFs);
    mockFs.rmdirSync = (p) => {
      rmdirCalled = true;
      originalRmdir(p);
    };

    try {
      await runner.terminateJob(job.id);
    } catch {}

    assert.equal(rmdirCalled, false, 'rmdirSync was NOT called because populated was never 0');
  });

  // GC Reader-Exclusion Interface Tests
  it('GC Reader-Exclusion: isReaderActive accurately reflects active vs terminal jobs', async () => {
    const job = runner.createJob({ imageId: 999 });
    assert.equal(runner.isReaderActive(999), true, 'QUEUED is active reader');

    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    assert.equal(runner.isReaderActive(999), true, 'RUNNING is active reader');

    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
    await runner.terminateJob(job.id);
    assert.equal(runner.isReaderActive(999), false, 'CANCELLED is not active reader');
  });

  // Safe Job ID validation
  it('Safe Job ID validation strictly rejects traversal and invalid identifiers', () => {
    assert.throws(() => assertSafeJobId(''), { code: 'INVALID_JOB_ID' });
    assert.throws(() => assertSafeJobId('../etc/passwd'), { code: 'PATH_TRAVERSAL_DETECTED' });
    assert.throws(() => assertSafeJobId('job/123'), { code: 'PATH_TRAVERSAL_DETECTED' });
    assert.throws(() => assertSafeJobId('job\\123'), { code: 'PATH_TRAVERSAL_DETECTED' });
    assert.throws(() => assertSafeJobId('a'.repeat(65)), { code: 'INVALID_JOB_ID' });
    assert.throws(() => assertSafeJobId('job$name'), { code: 'INVALID_JOB_ID' });
    assert.doesNotThrow(() => assertSafeJobId('valid-job_123-uuid'));
  });

  // ==========================================
  // W08-R1 ADVERSARIAL CLOSURE TESTS
  // ==========================================

  // Adversarial Admission Race Test: Delayed Enrollment
  it('W08-R1 Adversarial: Startup gate blocks payload until enrollment confirms; deliberate enrollment delay keeps payload blocked', async () => {
    const job = runner.createJob({ imageId: 501 });
    let payloadExecuted = false;

    // Simulate child process that executes payload ONLY when gate is released
    const gatedChild = new EventEmitter();
    gatedChild.pid = 7788;
    gatedChild.kill = () => true;
    const gateStream = {
      writes: [],
      write(chunk) {
        this.writes.push(chunk);
        payloadExecuted = true; // Payload executes upon gate release
      },
      end() {}
    };
    gatedChild.stdio = [null, null, null, gateStream];
    runner.spawn = () => gatedChild;

    // Intercept writeFileSync to inject deliberate delay and verify payload is blocked
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    let delayedWriteInvoked = false;

    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.procs')) {
        delayedWriteInvoked = true;
        // Prior to cgroup.procs write and readback, payload MUST be blocked
        assert.equal(payloadExecuted, false, 'Payload MUST NOT execute while enrollment is in-flight');
      }
      originalWrite(p, data);
    };

    assert.equal(payloadExecuted, false, 'Payload not executed before admitAndSpawn');
    await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    assert(delayedWriteInvoked, 'cgroup.procs write was executed');
    assert.equal(payloadExecuted, true, 'Payload executed only AFTER verified enrollment');
    assert.equal(gateStream.writes.length, 1, 'Gate stream received release signal');
  });

  // Adversarial Admission Race Test: Admission Failure Terminating Gated Child
  it('W08-R1 Adversarial: Admission failure terminates child with SIGKILL and gate is NEVER released', async () => {
    const job = runner.createJob({ imageId: 502 });
    let payloadExecuted = false;

    const gatedChild = new EventEmitter();
    gatedChild.pid = 7789;
    gatedChild.killSignals = [];
    gatedChild.kill = (sig) => {
      gatedChild.killSignals.push(sig);
      return true;
    };
    const gateStream = {
      writes: [],
      write() { payloadExecuted = true; },
      end() {},
      destroy() { this.destroyed = true; }
    };
    gatedChild.stdio = [null, null, null, gateStream];
    runner.spawn = () => gatedChild;

    // Force enrollment failure
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.procs')) {
        throw new Error('EPERM: cgroup.procs permission denied');
      }
      mockFs.files.set(p, String(data));
    };

    await assert.rejects(
      () => runner.admitAndSpawn(job.id, 'python3', ['inference.py']),
      (err) => err.code === 'CGROUP_ADMISSION_FAILED'
    );

    assert(gatedChild.killSignals.includes('SIGKILL'), 'Gated child was terminated with SIGKILL');
    assert.equal(payloadExecuted, false, 'Payload NEVER executed because gate was never opened');
    assert.equal(gateStream.writes.length, 0, 'Zero bytes written to gate pipe');
    assert(gateStream.destroyed, 'Gate pipe destroyed on failure');
  });

  // Section 4 Test 1: Direct child exit while descendant remains
  it('W08-R1 Test 1: Direct child exit while descendant remains triggers cgroup.kill and verifies populated 0', async () => {
    const job = runner.createJob({ imageId: 503 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Direct child exits, but descendant keeps cgroup populated
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let killCount = 0;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        killCount++;
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    await runner.terminateJob(job.id);
    assert.equal(killCount, 1, 'cgroup.kill triggered to sweep remaining descendants');
    assert(!mockFs.dirs.has(jobCgroupPath), 'Cgroup cleanly removed after descendants terminated');
  });

  // Section 4 Test 2: Successful inference while descendant remains
  it('W08-R1 Test 2: Successful inference (commitResult) sweeps rogue surviving descendants with cgroup.kill', async () => {
    const job = runner.createJob({ imageId: 504 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Child finishes inference and calls commitResult, but left a background descendant
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let killDispatched = false;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        killDispatched = true;
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    const res = await runner.commitResult(job.id, { predicted_class: 'landslide' });
    assert.equal(res.state, ClassifierJobState.SUCCEEDED);
    assert(killDispatched, 'commitResult swept surviving background descendant');
    assert(!mockFs.dirs.has(jobCgroupPath), 'Cgroup directory removed after populated 0');
  });

  // Section 4 Test 3: Failed inference while descendant remains
  it('W08-R1 Test 3: Failed inference (handleJobFailure) sweeps surviving descendants with cgroup.kill', async () => {
    const job = runner.createJob({ imageId: 505 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Child failed, but left background descendants
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let killDispatched = false;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        killDispatched = true;
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    await runner.handleJobFailure(job.id, new Error('Inference subprocess crash'), true);
    assert(killDispatched, 'handleJobFailure swept remaining descendants');
    assert(!mockFs.dirs.has(jobCgroupPath), 'Cgroup unlinked');
  });

  // Section 4 Test 4: Retry requested while old cgroup remains populated
  it('W08-R1 Test 4: Retry requested while old cgroup remains populated sweeps old cgroup before new spawn', async () => {
    const job = runner.createJob({ imageId: 506 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Attempt 1 fails
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
    await runner.handleJobFailure(job.id, new Error('Attempt 1 timeout'), true);
    assert.equal(job.state, ClassifierJobState.FAILED_RETRYABLE);

    // Simulate rogue descendant resurrecting or lingering in old cgroup directory
    mockFs.dirs.add(jobCgroupPath);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let killSweepOnRetry = false;
    const originalWrite = mockFs.writeFileSync.bind(mockFs);
    mockFs.writeFileSync = (p, data) => {
      if (p.endsWith('cgroup.kill')) {
        killSweepOnRetry = true;
        mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');
      }
      originalWrite(p, data);
    };

    // Attempt 2: admitAndSpawn
    await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    assert(killSweepOnRetry, 'admitAndSpawn swept old populated cgroup before admitting attempt 2');
    assert.equal(job.state, ClassifierJobState.RUNNING);
  });

  // Section 4 Test 5: Termination confirmation timeout
  it('W08-R1 Test 5: Termination confirmation timeout fails closed and NEVER removes cgroup', async () => {
    const job = runner.createJob({ imageId: 507 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);

    // Kernel refuses to transition populated to 0
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 1\n');

    let rmdirAttempted = false;
    const originalRmdir = mockFs.rmdirSync.bind(mockFs);
    mockFs.rmdirSync = (p) => {
      rmdirAttempted = true;
      originalRmdir(p);
    };

    await assert.rejects(
      () => runner.terminateJob(job.id),
      (err) => err.code === 'CGROUP_TERMINATION_UNCONFIRMED'
    );

    assert.equal(rmdirAttempted, false, 'rmdir must NOT be attempted when populated 0 times out');
    assert(mockFs.dirs.has(jobCgroupPath), 'Cgroup directory preserved');
  });

  // Section 4 Test 6: Cgroup removal failure
  it('W08-R1 Test 6: Cgroup removal failure throws CGROUP_CLEANUP_FAILED', async () => {
    const job = runner.createJob({ imageId: 508 });
    const { jobCgroupPath } = await runner.admitAndSpawn(job.id, 'python3', ['inference.py']);
    mockFs.files.set(`${jobCgroupPath}/cgroup.events`, 'populated 0\n');

    mockFs.rmdirSync = () => {
      const err = new Error('EPERM: operation not permitted');
      err.code = 'EPERM';
      throw err;
    };

    await assert.rejects(
      () => runner.terminateJob(job.id),
      (err) => err.code === 'CGROUP_CLEANUP_FAILED' && err.statusCode === 500
    );
  });
});
