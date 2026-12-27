# The public keys of runner releases

One file for each key, `<id>.pem`: the key in use and the one that follows it. `infra/runner/sign.sh new-key <id>`
makes a pair and says which half belongs here. The other half stays on the owner's own machine.

They are part of the runner image, so a release that is installed brings the keys that the next one is checked with.
