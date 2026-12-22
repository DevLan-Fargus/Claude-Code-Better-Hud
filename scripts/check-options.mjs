// Checks that .claude-plugin/plugin.json lists the options of hooks/register.tsx's OPTIONS
// table: the same keys, in the same order, with the same defaults, each titled by its group; and
// that the README's table gives the same defaults.
// Run from the mod's folder: node scripts/check-options.mjs
import fs from 'node:fs'

const source = fs.readFileSync('hooks/register.tsx', 'utf8')
const table = source.slice(source.indexOf('export const OPTIONS = ['), source.indexOf('] as const satisfies'))
const options = [...table.matchAll(/\{ key: '(\w+)', label: '([^']+)', group: '([^']+)', value: ([^,}]+?)[,\s}]/g)].map(
  ([, key, label, group, value]) => ({ key, label, group, value: JSON.parse(value.replace(/'/g, '"')) }),
)
const config = JSON.parse(fs.readFileSync('.claude-plugin/plugin.json', 'utf8')).userConfig
const fields = Object.entries(config)
const problems = []
const readme = fs.readFileSync('README.md', 'utf8')
if (fields.length !== options.length) problems.push(`${options.length} options, ${fields.length} userConfig fields`)
options.forEach((option, i) => {
  const [key, field] = fields[i] ?? []
  if (key !== option.key) return problems.push(`#${i + 1}: ${option.key} in OPTIONS, ${key} in userConfig`)
  if (field.default !== option.value) problems.push(`${key}: default ${field.default}, OPTIONS says ${option.value}`)
  if (field.title !== `${option.group} · ${option.label}`) problems.push(`${key}: title "${field.title}"`)
  const row = readme.split('\n').find(line => line.startsWith(`| ${option.group} | \`${key}\` |`))
  if (row?.split('|')[4]?.trim() !== `\`${option.value}\``) problems.push(`${key}: README row missing or with another default`)
})
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`${options.length} options: plugin.json and README agree with OPTIONS.`)
