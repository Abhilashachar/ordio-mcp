#!/bin/sh
# Pack directory/openai/plugin into the ZIP that OpenAI's plugin portal takes.
# The manifest has to sit at the ZIP root, so zip from inside the folder.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="$here/ordio-chatgpt-plugin.zip"
rm -f "$out"
cd "$here/plugin"
zip -q -X -r "$out" plugin.json mcp.json skills assets
echo "$out"
