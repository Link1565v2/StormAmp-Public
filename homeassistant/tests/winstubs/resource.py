"""Stand-in for Linux's resource, only so Home Assistant's test harness imports on Windows (see fcntl.py here)."""
RLIMIT_NOFILE = 7


def getrlimit(what):
    return (8192, 8192)


def setrlimit(what, limits):
    pass
