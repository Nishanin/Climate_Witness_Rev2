/**
 * CLIMORA Observation Attachment Capability (OAC)
 * Native Linux Storage Filesystem Helper (N-API)
 *
 * Implements strict root-confined, descriptor-relative, atomic filesystem operations:
 * - init_storage_root: establishes and validates the trusted storage root directory descriptor
 * - open_dir_beneath: component-by-component directory traversal strictly confined beneath root descriptor
 * - open_dir: opens a directory path strictly verified to reside beneath the trusted storage root
 * - open_dir_at: descriptor-relative directory opening with O_NOFOLLOW
 * - close_fd: close open file or directory descriptor
 * - rename_noreplace: atomic rename using renameat2(..., RENAME_NOREPLACE)
 * - unlink_at: descriptor-relative unlinking using unlinkat()
 * - fsync_fd: synchronous directory/file metadata flush using fsync()
 */

#define NAPI_VERSION 8
#include <node_api.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>

#if defined(__linux__)
#include <fcntl.h>
#include <unistd.h>
#include <sys/syscall.h>
#include <sys/stat.h>
#include <sys/types.h>

#ifndef RENAME_NOREPLACE
#define RENAME_NOREPLACE (1 << 0)
#endif

#ifndef SYS_renameat2
#if defined(__x86_64__)
#define SYS_renameat2 316
#elif defined(__aarch64__)
#define SYS_renameat2 276
#endif
#endif

static int linux_renameat2(int olddirfd, const char *oldpath, int newdirfd, const char *newpath, unsigned int flags) {
#if defined(SYS_renameat2)
  return syscall(SYS_renameat2, olddirfd, oldpath, newdirfd, newpath, flags);
#else
  errno = ENOSYS;
  return -1;
#endif
}

// Global trusted storage root descriptor and canonical path
static int g_storage_root_fd = -1;
static char g_storage_root_path[1024] = {0};
#endif

static void throw_system_error(napi_env env, const char *syscall_name, int err_num) {
  char msg[256];
  snprintf(msg, sizeof(msg), "%s failed: %s (errno %d)", syscall_name, strerror(err_num), err_num);
  napi_throw_error(env, NULL, msg);
}

/**
 * Validates that a filename/component is a safe, single relative path component.
 * Rejects slashes, backslashes, empty names, control characters, lengths > 255, and '.' or '..' navigation.
 */
static int is_safe_component(const char *name) {
  if (!name || name[0] == '\0') return 0;
  size_t len = strlen(name);
  if (len == 0 || len > 255) return 0;
  if (strcmp(name, ".") == 0 || strcmp(name, "..") == 0) return 0;
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)name[i];
    if (c == '/' || c == '\\' || c < 32 || c == 127) return 0;
  }
  return 1;
}

/**
 * init_storage_root(root_path: string) -> number (root_fd)
 * Establishes the trusted storage-root directory descriptor from validated configuration.
 */
static napi_value InitStorageRoot(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 1;
  napi_value args[1];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 1) {
    napi_throw_type_error(env, NULL, "Expected storage root path string");
    return NULL;
  }

  char path_buf[1024];
  size_t path_len;
  status = napi_get_value_string_utf8(env, args[0], path_buf, sizeof(path_buf), &path_len);
  if (status != napi_ok || path_len == 0 || path_buf[0] != '/') {
    napi_throw_type_error(env, NULL, "Storage root must be an absolute path starting with /");
    return NULL;
  }

  // Fail-closed against silent replacement: reject if already initialized to a different path
  if (g_storage_root_fd >= 0) {
    if (strcmp(path_buf, g_storage_root_path) == 0) {
      // Idempotent re-initialization with identical path
      napi_value result;
      status = napi_create_int32(env, g_storage_root_fd, &result);
      return result;
    }
    napi_throw_error(env, "EPERM", "STORAGE_ROOT_ALREADY_INITIALIZED: Cannot replace or redirect existing storage root");
    return NULL;
  }

  // Open storage root with O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW
  int fd = open(path_buf, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
  if (fd < 0) {
    throw_system_error(env, "open(storage_root)", errno);
    return NULL;
  }

  g_storage_root_fd = fd;
  strncpy(g_storage_root_path, path_buf, sizeof(g_storage_root_path) - 1);
  g_storage_root_path[sizeof(g_storage_root_path) - 1] = '\0';

  napi_value result;
  status = napi_create_int32(env, fd, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "init_storage_root requires Linux platform");
  return NULL;
#endif
}

/**
 * open_dir_beneath(root_fd: number, rel_subpath: string) -> number (fd)
 * Traverses component-by-component strictly confined beneath root descriptor.
 * Rejects any attempt to traverse outside (no leading '/', no '..').
 */
static napi_value OpenDirBeneath(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 2;
  napi_value args[2];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 2) {
    napi_throw_type_error(env, NULL, "Expected (root_fd, rel_subpath)");
    return NULL;
  }

  int32_t root_fd;
  char rel_buf[1024];
  size_t rel_len;

  if (napi_get_value_int32(env, args[0], &root_fd) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], rel_buf, sizeof(rel_buf), &rel_len) != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid arguments to open_dir_beneath");
    return NULL;
  }

  // Must be strictly relative (cannot start with '/')
  if (rel_buf[0] == '/' || rel_buf[0] == '\\') {
    napi_throw_error(env, "EACCES", "Path must be relative to storage root (cannot start with slash)");
    return NULL;
  }

  // Duplicate root descriptor for traversal
  int cur_fd = fcntl(root_fd, F_DUPFD_CLOEXEC, 0);
  if (cur_fd < 0) {
    throw_system_error(env, "fcntl(F_DUPFD_CLOEXEC)", errno);
    return NULL;
  }

  // Component-by-component traversal relative to root descriptor
  char *saveptr = NULL;
  char *component = strtok_r(rel_buf, "/", &saveptr);

  while (component != NULL) {
    if (!is_safe_component(component)) {
      close(cur_fd);
      napi_throw_error(env, "EINVAL", "Path contains invalid characters or directory traversal navigation ('..')");
      return NULL;
    }

    int next_fd = openat(cur_fd, component, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
    if (next_fd < 0) {
      int err = errno;
      close(cur_fd);
      throw_system_error(env, "openat", err);
      return NULL;
    }

    close(cur_fd);
    cur_fd = next_fd;
    component = strtok_r(NULL, "/", &saveptr);
  }

  napi_value result;
  status = napi_create_int32(env, cur_fd, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "open_dir_beneath requires Linux platform");
  return NULL;
#endif
}

/**
 * open_dir(path: string) -> number (fd)
 * Enforces strict confinement to configured storage root.
 * If storage root is initialized, asserts path resides beneath storage root and traverses descriptor-relative.
 */
static napi_value OpenDir(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 1;
  napi_value args[1];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 1) {
    napi_throw_type_error(env, NULL, "Expected directory path string");
    return NULL;
  }

  char path_buf[1024];
  size_t path_len;
  status = napi_get_value_string_utf8(env, args[0], path_buf, sizeof(path_buf), &path_len);
  if (status != napi_ok || path_len == 0 || path_buf[0] != '/') {
    napi_throw_type_error(env, NULL, "Invalid directory path (must be absolute)");
    return NULL;
  }

  // If storage root is established, enforce strict confinement
  if (g_storage_root_fd >= 0) {
    size_t root_len = strlen(g_storage_root_path);
    if (strncmp(path_buf, g_storage_root_path, root_len) != 0 ||
        (path_buf[root_len] != '\0' && path_buf[root_len] != '/')) {
      napi_throw_error(env, "EACCES", "STORAGE_ROOT_ESCAPE: Directory path is outside configured storage root");
      return NULL;
    }

    const char *rel_part = path_buf + root_len;
    while (*rel_part == '/') rel_part++;

    if (*rel_part == '\0') {
      // Return duplicated root fd
      int dup_fd = fcntl(g_storage_root_fd, F_DUPFD_CLOEXEC, 0);
      if (dup_fd < 0) {
        throw_system_error(env, "fcntl(F_DUPFD_CLOEXEC)", errno);
        return NULL;
      }
      napi_value res;
      napi_create_int32(env, dup_fd, &res);
      return res;
    }

    // Traverse relative components beneath trusted root descriptor
    char rel_copy[1024];
    strncpy(rel_copy, rel_part, sizeof(rel_copy) - 1);
    rel_copy[sizeof(rel_copy) - 1] = '\0';

    int cur_fd = fcntl(g_storage_root_fd, F_DUPFD_CLOEXEC, 0);
    char *saveptr = NULL;
    char *component = strtok_r(rel_copy, "/", &saveptr);
    while (component != NULL) {
      if (!is_safe_component(component)) {
        close(cur_fd);
        napi_throw_error(env, "EINVAL", "Path contains unsafe component");
        return NULL;
      }
      int next_fd = openat(cur_fd, component, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
      if (next_fd < 0) {
        int err = errno;
        close(cur_fd);
        throw_system_error(env, "openat", err);
        return NULL;
      }
      close(cur_fd);
      cur_fd = next_fd;
      component = strtok_r(NULL, "/", &saveptr);
    }

    napi_value res;
    napi_create_int32(env, cur_fd, &res);
    return res;
  }

  // Fail-closed: storage root MUST be explicitly initialized before any directory can be opened
  napi_throw_error(env, "EACCES", "STORAGE_ROOT_NOT_INITIALIZED: Cannot open directory before storage root is initialized");
  return NULL;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "open_dir requires Linux platform");
  return NULL;
#endif
}

/**
 * open_dir_at(parent_fd: number, component: string) -> number (fd)
 */
static napi_value OpenDirAt(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 2;
  napi_value args[2];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 2) {
    napi_throw_type_error(env, NULL, "Expected (parent_fd, component)");
    return NULL;
  }

  int32_t parent_fd;
  char comp_buf[256];
  size_t comp_len;

  if (napi_get_value_int32(env, args[0], &parent_fd) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], comp_buf, sizeof(comp_buf), &comp_len) != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid arguments to open_dir_at");
    return NULL;
  }

  if (!is_safe_component(comp_buf)) {
    napi_throw_error(env, "EINVAL", "Component contains invalid characters or directory traversal navigation");
    return NULL;
  }

  int sub_fd = openat(parent_fd, comp_buf, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
  if (sub_fd < 0) {
    throw_system_error(env, "openat", errno);
    return NULL;
  }

  napi_value result;
  status = napi_create_int32(env, sub_fd, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "open_dir_at requires Linux platform");
  return NULL;
#endif
}

/**
 * close_fd(fd: number) -> boolean
 */
static napi_value CloseFd(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 1;
  napi_value args[1];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 1) {
    napi_throw_type_error(env, NULL, "Expected descriptor integer");
    return NULL;
  }

  int32_t fd;
  status = napi_get_value_int32(env, args[0], &fd);
  if (status != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid descriptor integer");
    return NULL;
  }

  if (close(fd) < 0) {
    throw_system_error(env, "close", errno);
    return NULL;
  }

  napi_value result;
  napi_get_boolean(env, true, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "close_fd requires Linux platform");
  return NULL;
#endif
}

/**
 * rename_noreplace(old_dir_fd, old_name, new_dir_fd, new_name) -> boolean
 */
static napi_value RenameNoReplace(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 4;
  napi_value args[4];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 4) {
    napi_throw_type_error(env, NULL, "Expected (old_dir_fd, old_name, new_dir_fd, new_name)");
    return NULL;
  }

  int32_t old_dir_fd, new_dir_fd;
  char old_name[512], new_name[512];
  size_t len;

  if (napi_get_value_int32(env, args[0], &old_dir_fd) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], old_name, sizeof(old_name), &len) != napi_ok ||
      napi_get_value_int32(env, args[2], &new_dir_fd) != napi_ok ||
      napi_get_value_string_utf8(env, args[3], new_name, sizeof(new_name), &len) != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid arguments to rename_noreplace");
    return NULL;
  }

  if (!is_safe_component(old_name)) {
    napi_throw_error(env, "EINVAL", "old_name contains invalid characters or directory traversal components");
    return NULL;
  }
  if (!is_safe_component(new_name)) {
    napi_throw_error(env, "EINVAL", "new_name contains invalid characters or directory traversal components");
    return NULL;
  }

  int ret = linux_renameat2(old_dir_fd, old_name, new_dir_fd, new_name, RENAME_NOREPLACE);
  if (ret < 0) {
    throw_system_error(env, "renameat2", errno);
    return NULL;
  }

  napi_value result;
  napi_get_boolean(env, true, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "rename_noreplace requires Linux platform");
  return NULL;
#endif
}

/**
 * unlink_at(dir_fd, filename) -> boolean
 */
static napi_value UnlinkAt(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 2;
  napi_value args[2];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 2) {
    napi_throw_type_error(env, NULL, "Expected (dir_fd, filename)");
    return NULL;
  }

  int32_t dir_fd;
  char filename[512];
  size_t len;

  if (napi_get_value_int32(env, args[0], &dir_fd) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], filename, sizeof(filename), &len) != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid arguments to unlink_at");
    return NULL;
  }

  if (!is_safe_component(filename)) {
    napi_throw_error(env, "EINVAL", "filename contains invalid characters or directory traversal components");
    return NULL;
  }

  if (unlinkat(dir_fd, filename, 0) < 0) {
    throw_system_error(env, "unlinkat", errno);
    return NULL;
  }

  napi_value result;
  napi_get_boolean(env, true, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "unlink_at requires Linux platform");
  return NULL;
#endif
}

/**
 * fsync_fd(fd) -> boolean
 */
static napi_value FsyncFd(napi_env env, napi_callback_info info) {
#if defined(__linux__)
  size_t argc = 1;
  napi_value args[1];
  napi_status status = napi_get_cb_info(env, info, &argc, args, NULL, NULL);
  if (status != napi_ok || argc < 1) {
    napi_throw_type_error(env, NULL, "Expected descriptor integer");
    return NULL;
  }

  int32_t fd;
  if (napi_get_value_int32(env, args[0], &fd) != napi_ok) {
    napi_throw_type_error(env, NULL, "Invalid descriptor integer");
    return NULL;
  }

  if (fsync(fd) < 0) {
    throw_system_error(env, "fsync", errno);
    return NULL;
  }

  napi_value result;
  napi_get_boolean(env, true, &result);
  return result;
#else
  napi_throw_error(env, "PLATFORM_NOT_SUPPORTED", "fsync_fd requires Linux platform");
  return NULL;
#endif
}

/**
 * Module initialization
 */
static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor desc[] = {
    { "init_storage_root", NULL, InitStorageRoot, NULL, NULL, NULL, napi_default, NULL },
    { "open_dir_beneath", NULL, OpenDirBeneath, NULL, NULL, NULL, napi_default, NULL },
    { "open_dir", NULL, OpenDir, NULL, NULL, NULL, napi_default, NULL },
    { "open_dir_at", NULL, OpenDirAt, NULL, NULL, NULL, napi_default, NULL },
    { "close_fd", NULL, CloseFd, NULL, NULL, NULL, napi_default, NULL },
    { "rename_noreplace", NULL, RenameNoReplace, NULL, NULL, NULL, napi_default, NULL },
    { "unlink_at", NULL, UnlinkAt, NULL, NULL, NULL, napi_default, NULL },
    { "fsync_fd", NULL, FsyncFd, NULL, NULL, NULL, napi_default, NULL }
  };

  napi_define_properties(env, exports, sizeof(desc) / sizeof(desc[0]), desc);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
