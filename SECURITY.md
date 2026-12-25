# Security

Report a suspected vulnerability privately through
[GitHub’s security advisories](https://github.com/Muratovnik/pinpeck/security/advisories/new),
not in a public issue. Name the version of Pinpeck, the steps that show the problem and
what an attacker gains. Leave real notes, screenshots, page addresses and the pairing key
out of the report.

Fixes go into the latest release. Older versions don’t get updates.

These reports help most:

- a web page reads notes or settings, saves or changes a note, or uses the editor without you;
- another program or a page gets past the pairing key of the local server;
- something a mask covers, or data the documentation says is left out, reaches the agent,
  a screenshot or the clipboard;
- text on a page passes for your own request in what the agent gets;
- the installer runs or replaces a file it should have refused.

A program that already runs under your user account can read the notes database. That is a
known limit: the database is not encrypted.
