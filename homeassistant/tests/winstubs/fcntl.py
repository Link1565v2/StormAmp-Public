r"""Stand-in for Linux's fcntl, only so Home Assistant's test harness imports on Windows (tests\check_homeassistant.py puts this folder on PYTHONPATH there; never on Linux). The harness never takes the lock it names."""
LOCK_EX, LOCK_NB, LOCK_SH, LOCK_UN = 2, 4, 1, 8


def flock(fd, op):
    pass
