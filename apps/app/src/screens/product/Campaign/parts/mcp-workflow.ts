/**
 * Installed only by the repository owner. The release supplies the reviewed server.json.
 * The publishing job checks out no code and has no long-lived publisher secret.
 */
export const mcpWorkflow = `name: Publish released MCP metadata
on:
  release:
    types: [published]
permissions: {}
concurrency: mcp-registry-publish
jobs:
  publish:
    if: github.event.release.prerelease == false && github.event.repository.private == false
    runs-on: ubuntu-24.04
    environment: mcp-registry
    permissions:
      contents: read
      id-token: write
    steps:
      - name: Check the manifest at the released commit
        env:
          GH_TOKEN: \${{ github.token }}
          TAG: \${{ github.event.release.tag_name }}
        run: |
          set -euo pipefail
          gh api -H 'Accept: application/vnd.github.raw+json' "repos/$GITHUB_REPOSITORY/contents/server.json?ref=$GITHUB_SHA" > server.json
          owner=\${GITHUB_REPOSITORY%/*}
          version=\${TAG#v}
          jq -e --arg prefix "io.github.$owner/" --arg version "$version" '
            (.name | startswith($prefix)) and .version == $version and
            ((.packages | length) > 0 or (.remotes | length) > 0)
          ' server.json >/dev/null
      - name: Verify and run the official publisher
        run: |
          set -euo pipefail
          curl --proto '=https' --proto-redir '=https' -fsSL https://github.com/modelcontextprotocol/registry/releases/download/v1.8.68/mcp-publisher_linux_amd64.tar.gz -o publisher.tgz
          echo 'fa5afe0e023bebf4e009d22a719542de96854914d0337d4e619867196c31f362  publisher.tgz' | sha256sum --check -
          tar xzf publisher.tgz mcp-publisher
          ./mcp-publisher login github-oidc
          ./mcp-publisher publish
`;
