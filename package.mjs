import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { zipSync, unzipSync } from "fflate"
import assert from "node:assert/strict"

const files = {}
for (const entry of readdirSync("dist", {recursive:true, withFileTypes:true})) {
  if (!entry.isFile()) continue
  const path = (entry.parentPath + "/" + entry.name).replaceAll("\\", "/")
  files[path.slice("dist/".length)] = readFileSync(path)
}
writeFileSync("wintergenjam.zip", zipSync(files))
const built = unzipSync(readFileSync("wintergenjam.zip"))
const html = new TextDecoder().decode(built["index.html"])
assert(html.includes("<main>"))
for (const [,url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  assert(built[url.replace(/^\.\//, "")], "Missing asset " + url)
}
console.log("Verified wintergenjam.zip", Object.keys(built))
