#!/usr/bin/env python
"""Profile pool with file-based locking + crash-safe PID detection.

Used by:
  - flow_automation.py (worker): acquire/release a profile for one job
  - amazon-ads-mcp-v4.js (server): list pool status via subprocess call
"""
import os, json, time, sys

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flow_profiles.json')
LOCK_FILENAME = '.flow.lock'
# A lock is considered stale (worker died) if older than this AND its PID is dead.
STALE_AFTER_SECONDS = 30 * 60   # 30 min safety net


def _load_config():
    if not os.path.exists(CONFIG_PATH):
        raise FileNotFoundError(f'Missing config: {CONFIG_PATH}')
    with open(CONFIG_PATH, 'r', encoding='utf-8') as f:
        return json.load(f)


def _is_pid_alive(pid):
    """Cross-platform PID-alive check."""
    if not pid:
        return False
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if sys.platform == 'win32':
        # On Windows, OpenProcess + GetExitCodeProcess
        try:
            import ctypes
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            h = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if not h:
                return False
            code = ctypes.c_ulong(0)
            ok = ctypes.windll.kernel32.GetExitCodeProcess(h, ctypes.byref(code))
            ctypes.windll.kernel32.CloseHandle(h)
            return bool(ok) and code.value == STILL_ACTIVE
        except Exception:
            return True   # be conservative — assume alive if we can't check
    else:
        try:
            os.kill(pid, 0)
            return True
        except (OSError, ProcessLookupError):
            return False


def _lock_path(user_data_dir):
    return os.path.join(user_data_dir, LOCK_FILENAME)


def _read_lock(user_data_dir):
    p = _lock_path(user_data_dir)
    if not os.path.exists(p):
        return None
    try:
        with open(p, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return None


def _write_lock_atomic(user_data_dir, data):
    """Atomic create — fails if lock already exists. Returns True on success."""
    p = _lock_path(user_data_dir)
    try:
        # O_CREAT | O_EXCL = atomic create-or-fail
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, json.dumps(data).encode('utf-8'))
        finally:
            os.close(fd)
        return True
    except FileExistsError:
        return False
    except Exception:
        return False


def _is_lock_stale(lock_data):
    if not lock_data:
        return False
    pid = lock_data.get('pid')
    started = lock_data.get('started_at') or 0
    # Stale if PID is dead, OR very old AND PID not detectable
    if not _is_pid_alive(pid):
        return True
    if started and (time.time() - started) > STALE_AFTER_SECONDS:
        if not _is_pid_alive(pid):
            return True
    return False


def list_profiles():
    """Return list of {name, label, user_data_dir, status, current_job, last_used}.
    status ∈ {idle, busy, stale}.
    """
    cfg = _load_config()
    out = []
    for p in cfg.get('profiles', []):
        udd = p.get('user_data_dir', '')
        installed = os.path.exists(udd)
        lock = _read_lock(udd) if installed else None
        if not installed:
            status = 'missing'
            current_job = None
            started_at = None
        elif not lock:
            status = 'idle'
            current_job = None
            started_at = None
        else:
            stale = _is_lock_stale(lock)
            status = 'stale' if stale else 'busy'
            current_job = lock.get('job_id')
            started_at = lock.get('started_at')
        out.append({
            'name': p.get('name'),
            'label': p.get('label') or p.get('name'),
            'user_data_dir': udd,
            'installed': installed,
            'status': status,
            'current_job': current_job,
            'started_at': started_at,
        })
    return out


def acquire(job_id, prefer_lru=True):
    """Acquire an idle profile for the given job_id.
    Returns the profile dict {name, user_data_dir, ...} or None if none idle.
    Race-safe via atomic O_EXCL file creation.
    """
    cfg = _load_config()
    candidates = []
    for p in cfg.get('profiles', []):
        udd = p.get('user_data_dir', '')
        if not os.path.exists(udd):
            continue
        lock = _read_lock(udd)
        if lock and _is_lock_stale(lock):
            # Reclaim stale lock
            try:
                os.remove(_lock_path(udd))
            except Exception:
                pass
            lock = None
        if lock:
            continue   # busy
        # Track when this profile was last used (lock file mtime persists)
        last_used = 0
        try:
            mt = os.path.getmtime(_lock_path(udd))
            last_used = mt
        except Exception:
            pass
        candidates.append((last_used, p))
    if not candidates:
        return None
    # Least-recently-used first
    candidates.sort(key=lambda x: x[0])
    for _, p in candidates:
        udd = p['user_data_dir']
        data = {
            'pid': os.getpid(),
            'job_id': job_id,
            'started_at': time.time(),
        }
        if _write_lock_atomic(udd, data):
            return p
    return None


def release(user_data_dir):
    """Release the lock on a profile. Safe to call even if lock doesn't exist."""
    p = _lock_path(user_data_dir)
    try:
        if os.path.exists(p):
            os.remove(p)
    except Exception:
        pass


if __name__ == '__main__':
    # CLI: `py flow_profile_manager.py list` → JSON dump pool status
    if len(sys.argv) > 1 and sys.argv[1] == 'list':
        try:
            json.dump({'ok': True, 'profiles': list_profiles()}, sys.stdout, ensure_ascii=False)
        except Exception as e:
            json.dump({'ok': False, 'error': str(e)}, sys.stdout, ensure_ascii=False)
        sys.exit(0)
    print('Usage: py flow_profile_manager.py list', file=sys.stderr)
    sys.exit(1)
