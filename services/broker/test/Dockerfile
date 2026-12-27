# syntax=docker/dockerfile:1
# Where the suite of the broker runs on a machine that is no Linux: the programs of our own images, with the packages
# of the lock file and the tests. scripts/broker-tests.sh builds it. Nothing of it is released.
#
# MACHINE is the stage `machine` of services/broker/Dockerfile, so the browser is the one that production has.
ARG MACHINE=superseo-test/broker:machine
FROM ${MACHINE}
LABEL dev.superseo.tests=broker
# That stage has no npm. The version is `packageManager` of package.json.
ADD --checksum=sha256:9b0b04e6e79945566917f8411bb6f65fd2f3e1590426904e8500e1acc4b33561 \
  https://registry.npmjs.org/pnpm/-/pnpm-10.28.0.tgz /opt/pnpm.tgz
RUN mkdir /opt/pnpm && tar --extract --gzip --file=/opt/pnpm.tgz --directory=/opt/pnpm --strip-components=1 \
  && chmod 0755 /opt/pnpm/bin/pnpm.cjs && ln -s /opt/pnpm/bin/pnpm.cjs /usr/local/bin/pnpm && rm /opt/pnpm.tgz
WORKDIR /source
# The packages first: they are installed again only when a package.json or the lock file changed. One test takes the
# worker by its path, so its packages are here too.
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./*/*/package.json ./
# One package of the lock file is in a private repository. A build has no right to read that, so the context `nimerpay`
# is the package as this machine has it installed, and the lock file names that archive here. The rest is as locked.
COPY --from=nimerpay . /opt/nimerpay/package
RUN tar --create --gzip --exclude=node_modules --file=/opt/nimerpay.tgz --directory=/opt/nimerpay package \
  && sed --in-place 's#resolution: {commit: [0-9a-f]*, repo: git@github.com:roeehrl/nimerpay.git, type: git}#resolution: {tarball: file:/opt/nimerpay.tgz}#' pnpm-lock.yaml
RUN --mount=type=cache,id=superseo-tests-pnpm,target=/pnpm-store \
  pnpm install --frozen-lockfile --prod=false --store-dir /pnpm-store \
    --filter '@superseo/broker...' --filter '@superseo/worker...'
COPY . .
