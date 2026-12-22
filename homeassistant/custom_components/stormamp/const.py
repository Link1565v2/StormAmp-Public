"""Constants for the StormAmp integration."""

DOMAIN = "stormamp"
CONF_API_KEY = "api_key"
CONF_PERSON = "person"   # (whose key it is, as StormAmp names them: a new key must be the same person's)

# The server holds a players request open up to 25 s (remote.py WAIT); give it some slack.
LONG_POLL_TIMEOUT = 45
REQUEST_TIMEOUT = 15
RETRY_MIN = 5
RETRY_MAX = 60
