const fs = require('node:fs')
const pkg = process.env.WL_UI_ROOT
const {createRequire} = require('node:module')
const {chromium} = createRequire(pkg + '/package.json')('@playwright/test')
if(process.env.CODEX_SANDBOX === 'seatbelt')throw new Error("请用获授权的离线浏览器运行")
const visuals = {
 nav:'<section class="nav"><strong>采购管理</strong><div class="active">采购订单</div><div>到货管理</div></section>',
 panel:'<section class="panel"><strong>采购订单</strong><div class="line"></div><el-link type="primary">PO-26091036</el-link></section>',
 pad:'<section class="pad"><strong>订单信息</strong><div>申请部门　采购部</div></section>',
 status:'<div class="actions"><el-button type="primary">查询</el-button><el-button>重置</el-button></div><div class="actions"><el-tag type="success">已完成</el-tag><el-tag type="warning">待确认</el-tag><el-tag type="danger">未通过</el-tag></div>',
 text:'<section><strong>审核意见</strong><p>提交后通知申请人</p><small>最近更新于 10:30</small><el-input placeholder="请输入意见"></el-input></section>',
 fill:'<section class="flat"><el-table :data="records"><el-table-column prop="n" label="物料" align="center"/><el-table-column prop="qty" label="数量" align="center" /></el-table></section>',
 type:'<div class="type">¥ 86,200</div><div class="ttl">采购订单</div><div class="sub">订单信息</div><div>供应商　明川金属</div><small>金额单位为元</small><div class="mini">PO-26091036</div>',
 weight:'<div v-for="(n,i) in weights" class="weight" :style="{fontWeight:\'var(--wl-font-weight-\'+n+\')\'}">{{i}}　采购订单</div>',
 line:'<div class="lines" v-for="n in [1,4,7]" :style="{lineHeight:\'var(--wl-line-height-\'+n+\')\'}">第 {{n}} 档<br>分批到货需逐项核对<br>数量和交货日期。</div>',
 size:'<div class="actions"><el-button type="primary" size="small">查询</el-button><el-button>重置</el-button><el-button size="large">导出</el-button></div>',
 radius:'<div class="actions"><el-button type="primary">确认</el-button><el-button round>取消</el-button><el-button circle>+</el-button></div><div class="actions"><el-tag type="success">已完成</el-tag></div>',
 form:'<el-form label-position="left" label-width="68px"><el-form-item label="单号"><el-input model-value="PO-26091036"/></el-form-item><el-form-item label="物料"><el-input placeholder="请输入名称"/></el-form-item><div class="actions"><el-button type="primary">查询</el-button><el-button>重置</el-button></div></el-form>',
 tree:'<el-tree :data="[{label:\'全部物料\',id:1,children:[{label:\'金属原料\',id:2}]}]" :current-node-key="2" node-key="id" highlight-current default-expand-all/>',
 table:'<el-table :data="records.slice(0,2)"><el-table-column prop="n" label="物料" align="center"/><el-table-column prop="qty" label="数量" align="center"/></el-table><div class="pages"><el-pagination layout="prev, pager, next" :total="30" background /></div>',
 border:'<el-form label-position="top"><el-form-item label="采购单号"><el-input model-value="PO-26091036"/></el-form-item></el-form><el-descriptions :column="1" border><el-descriptions-item label="物料">冷轧卷板</el-descriptions-item><el-descriptions-item label="数量">20 卷</el-descriptions-item></el-descriptions>',
 shade:'<div class="dim"><el-card shadow="never"><strong>确认提交订单</strong><div class="actions"><el-button size="small" type="primary">确认</el-button><el-button size="small">取消</el-button></div></el-card></div>',
 shadow:'<el-card :style="{boxShadow:\'var(--wl-\'+n+\')\'}" v-for="(n,i) in shades" class="shaded" shadow="never"><strong>{{i}}</strong>　采购详情</el-card>',
}
;(async() => {
 const browser = await chromium.launch({headless:true})
 try{
 const page = await browser.newPage({viewport:{width:300,height:520},deviceScaleFactor:1})
 page.on('pageerror',err => {throw err})
 await page.route('**/*',route => route.abort())
 await page.setContent('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><div id="app"></div></body></html>')
 await page.addScriptTag({path:pkg + '/node_modules/vue/dist/vue.global.prod.js'})
 await page.addScriptTag({path:pkg + '/node_modules/element-plus/dist/index.full.min.js'})
 await page.addStyleTag({path:pkg + '/node_modules/element-plus/dist/index.css'})
 await page.addStyleTag({path:pkg + '/dist/themes/base.css'})
 await page.addStyleTag({content:`body{font:var(--wl-font-size-body)/1.6 var(--wl-font-family-sans);margin:0;color:var(--wl-text-regular)}
 #app{width:264px;padding:12px;background:var(--wl-surface-page)}
 main{padding:12px; background:var(--wl-surface-panel);border-radius:var(--wl-panel-radius)}
 strong,.ttl,.sub{font-weight:var(--wl-font-weight-semi);color:var(--wl-text-primary)}
 .nav{width:var(--wl-sidebar-width);color:white;background:var(--wl-sidebar-bg);padding:8px;border-radius:var(--wl-radius-control);box-sizing:border-box}
 .nav strong{display:block;color:white; padding:4px 10px 8px}.nav div{font-size:var(--wl-menu-item-font-size);padding:0 12px;line-height:var(--wl-menu-item-height)}
 .active{background:var(--wl-sidebar-bg-active);border-radius:var(--wl-radius-control)}
 .line{border-top:1px solid var(--wl-border-color);margin:8px 0}
 .pad{padding:var(--wl-padding);background:var(--wl-fill-color-light);border-radius:var(--wl-radius-control)}
 .actions,.pages{display:flex;justify-content:center;gap:var(--wl-toolbar-gap);align-items:center}
 .el-button+.el-button{margin-left:0}.actions+.actions,.pages,.el-card .actions{margin-top:12px}
 small{display:block;color:var(--wl-text-secondary);font-size:var(--wl-font-size-small);margin:4px 0 8px}
 p{margin:6px 0}.type{font-size:var(--wl-font-size-extra-large);color:var(--wl-color-primary);line-height:1.2}
 .ttl{font-size:var(--wl-font-size-large)}.sub{font-size:var(--wl-font-size-medium)}
 .mini{font-size:var(--wl-font-size-extra-small)}.weight{line-height:26px}
 .lines{margin:8px 0;background:var(--wl-fill-color-light);padding:6px 12px;border-radius:var(--wl-radius-control)}
 .dim{background:var(--wl-mask-color);padding:14px}.el-card__body{padding:12px}
 .shaded{margin:10px 0 16px}
 .frame-size .el-button{padding-inline:12px}
 .frame-tree,.frame-shade{padding:0}
 .frame-tree .el-tree{border-radius:var(--wl-tree-radius)}
 `})
 const shots = {}, metrics = {}
 const base = JSON.parse(fs.readFileSync(pkg + '/dist/themes/base.json','utf8'))
 // 所有图例依次使用同一个挂载点，不并发改写页面。
 const capture = async ([id,template]) => {
 await page.evaluate(async({template,id}) => {
 if(window.previewApp)window.previewApp.unmount()
 window.previewApp = Vue.createApp({template:'<main class="frame-' + id + '">' + template + '</main>',data(){return {weights:{'主文':'primary','细体':'light','常规':'regular','中等':'medium','半粗':'semi'},shades:{'标准':'shadow','轻度':'shadow-light','中度':'shadow-lighter','深层':'shadow-dark'},records:[{n:'冷轧卷板',qty:'20 卷'},{n:'耐热轴承',qty:'38 套'},{n:'液压泵',qty:'4 台'}]}}})
 window.previewApp.use(ElementPlus).mount('#app');await Vue.nextTick();await document.fonts.ready
 },{id,template})
 await page.waitForTimeout(150)
 if(id === 'fill' || id === 'table'){
   const m = await page.locator('#app .el-table').evaluate(table => {
     const measure = selector => Array.from(table.querySelectorAll(selector),node => ({
       height: node.getBoundingClientRect().height,
       align:getComputedStyle(node.querySelector('.cell')).textAlign
     }))
     return {classes:table.className,headers:measure('.el-table__header th:not(.gutter)'),cells:measure('.el-table__body tr.el-table__row td')}
   })
   for (const [group,token] of [['headers','--wl-table-header-height'],['cells','--wl-table-row-height']]){
     if (!m[group].length || m[group].some(cell => cell.height + 'px' !== base[token] || cell.align !== 'center'))
       throw Error(id + ' 示意图实际尺寸或对齐与标准不一致 ' + JSON.stringify(m))
   }
   console.log(id, '表头和数据行实际尺寸',m.headers[0].height,m.cells[0].height)
   metrics[id] = m
 }
 const area = page.locator('#app')
 const box = await area.boundingBox()
 const buf = await area.screenshot({path:id + '.png',animations:"disabled"})
 shots[id] = [box.width,box.height];console.log(id,shots[id],buf.length)
 }
 await Object.entries(visuals).reduce((previous, example) =>
   previous.then(() => capture(example)), Promise.resolve())
 fs.writeFileSync('shots.json',JSON.stringify(shots,null,2))
 fs.writeFileSync('measurements.json',JSON.stringify(metrics,null,2))
 }finally{await browser.close()}
})()
