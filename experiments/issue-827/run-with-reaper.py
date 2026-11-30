#!/usr/bin/env python3
"""Run daemon integration checks in a Linux container whose PID 1 does not reap."""

import ctypes
import os
import subprocess
import sys


def main(command):
    if sys.platform != 'linux' or not command:
        raise SystemExit('Usage on Linux: python3 run-with-reaper.py COMMAND [ARGS]')
    libc = ctypes.CDLL(None, use_errno=True)
    pr_set_child_subreaper = 36
    if libc.prctl(pr_set_child_subreaper, 1, 0, 0, 0) != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))
    process = subprocess.Popen(command)
    while True:
        pid, status = os.wait()
        if pid == process.pid:
            process.returncode = os.waitstatus_to_exitcode(status)
            return process.returncode if process.returncode >= 0 else 128 - process.returncode


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
