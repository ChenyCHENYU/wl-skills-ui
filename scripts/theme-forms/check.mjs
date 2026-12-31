// Reuse the consumer's importer. Never write into the source package.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const { importForm } = await import(pathToFileURL(join(process.env.WL_UI_ROOT, 'bin/theme-office.mjs')))
await Promise.all(process.argv.slice(2).map(async file => {
  const result = await importForm(file, 'verification-only', { requireCurrent: true })
  if (result.base !== 'base' || Object.keys(result.tokens).length) throw Error('模板含有已填写的值：' + file)
  console.log('通过包内导入器校验', file)
}))
