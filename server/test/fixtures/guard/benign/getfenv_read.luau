-- reading a plain global through getfenv stays a lint, not a tripwire
print(getfenv(1).script)
