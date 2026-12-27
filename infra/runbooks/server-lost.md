# The server is lost

## When this applies

It does not answer in the private network, the outside checker pages for all three names, and the console of Hetzner shows it gone, broken or not to be started.
Or somebody else was in it.

## What the platform does by itself

Nothing. The backup of last night is at R2, where nobody can delete or overwrite it for 35 days.

## What you do

1. **Is it lost?** Try the console of Hetzner first: "Power", then "Reset". A restart takes 5 minutes, and everything comes up by itself. Hetzner's status page says whether the
   location has a fault.
2. **Somebody was in it.** Do not restart it. Cut it off with the firewall at Hetzner, by taking every rule out, and keep its disk.
3. Otherwise follow [rebuild.md](../rebuild.md) line by line. It takes about 2 hours. You need the file of `secrets.sh save` with its passphrase, and the private key of the
   backups. The old volume, when it is there, has more than any backup.
4. **Sending stays off until the reconciling job has run.** It knows what had left already after the backup. Without it people get the same email twice.

The Mac mini needs nothing: it finds the new server by its name.

## It is over when

Part 8 of `rebuild.md` is done: a backup of the new server is there, its drill passed, the alerts are quiet, and sending was turned on with
`infra/backup/restore.sh --sending-on`.
