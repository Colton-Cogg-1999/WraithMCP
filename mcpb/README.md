# Wraith MCP bundle

The desktop bundle requires Node.js 20 or newer and asks for one project directory. It includes the server and its locked production dependencies. Browser checks require a separate Playwright installation.

To package a new version from a clean checkout, update the versions in the package, server, CLI and manifests together. Run these commands from the repository root on Linux.

```sh
npm ci
npm run build
npm test
stage=$(mktemp -d)
mkdir -p "$stage/server/dist"
cp mcpb/manifest.json "$stage/"
cp package.json package-lock.json LICENSE "$stage/server/"
cp dist/bin.js "$stage/server/dist/"
npm ci --prefix "$stage/server" --omit=dev --ignore-scripts
version=$(node -p "require('./package.json').version")
file="wraith-mcp-$version.mcpb"
npx --yes @anthropic-ai/mcpb@2.1.2 validate "$stage/manifest.json"
npx --yes @anthropic-ai/mcpb@2.1.2 pack "$stage" "$file"
sha256sum "$file" > "$file.sha256"
```

Unpack and test the actual bundle against a disposable project. Upload it and its checksum to the corresponding GitHub release. Update the download URL and SHA-256 in `server.json` using those exact bytes. The manually dispatched **Publish MCP Registry** workflow verifies the public file and publisher signature and uses GitHub OIDC from main. Only dispatch for a new version.
