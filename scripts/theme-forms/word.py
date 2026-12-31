from sections import pages, quick, appendix
from docx import Document
from docx.image.image import Image
from docx.enum.text import WD_ALIGN_PARAGRAPH as Align
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT as V,WD_ROW_HEIGHT_RULE
from docx.shared import Pt,RGBColor
from docx.oxml import OxmlElement as E
from docx.oxml.ns import qn
doc=Document()
sec=doc.sections[0];sec.page_width=Pt(595);sec.page_height=Pt(842)
sec.left_margin=sec.right_margin=Pt(25);sec.top_margin=Pt(28);sec.bottom_margin=Pt(31)
sec.footer_distance=Pt(15)
def attr(el,**kwargs):
    for k,v in kwargs.items():el.set(qn('w:'+k),str(v))
    return el
def add(el,name,**kwargs):
    out=attr(E('w:'+name),**kwargs);el.append(out);return out
def ink(x,sz,fg='000000',b=False):
    x.font.name="Arial";x.font.size=Pt(sz);x.font.bold=b;x.font.color.rgb=RGBColor.from_string(fg)
    fonts=x._element.get_or_add_rPr().rFonts
    attr(fonts,eastAsia="PingFang SC",ascii="Arial",hAnsi="Arial")
    return x
for key,size in [('Normal',10.5),('Title',20),('Heading 1',17),('Heading 2',13)]:
    s=doc.styles[key];ink(s,size,b=(key!='Normal'))
    x=s._element.get_or_add_pPr()
    for b in x.findall(qn('w:pBdr')):x.remove(b)
    s.paragraph_format.space_before=Pt(0);s.paragraph_format.space_after=Pt(5)
    s.paragraph_format.line_spacing=1.12
def paragraph(txt,sz=10.5,fg='344760',b=False,before=0,after=6,title=None,split=False):
    p=doc.add_paragraph(style=title or 'Normal')
    if split:p.paragraph_format.page_break_before=True
    p.paragraph_format.space_before=Pt(before);p.paragraph_format.space_after=Pt(after)
    ink(p.add_run(txt),sz,fg,b)
    return p
dark='233D64';blue='3157D5';quiet='596C86';pale='E7F0FF'
def table(widths,amount):
    tab=doc.add_table(rows=amount,cols=len(widths))
    tab.autofit=False
    tab.alignment=WD_TABLE_ALIGNMENT.CENTER
    props=tab._tbl.tblPr
    border=add(props,'tblBorders')
    for side in ['top','bottom','left','right','insideV','insideH']:add(border,side,val='single',sz=4,color="DBE4F0")
    margins=add(props,'tblCellMar')
    for side in ['top','bottom','left','right']:add(margins,side,w=85 if side in ('left','right') else 14,type='dxa')
    for col,w in zip(tab.columns,widths):col.width=Pt(w)
    for tr in tab.rows:
        add(tr._tr.get_or_add_trPr(),'cantSplit')
        for td,w in zip(tr.cells,widths):td.width=Pt(w)
    return tab
def write(c,txt,sz=9.3,fg='2D405C',b=False,bg='FFFFFF',center=False):
    c.vertical_alignment=V.CENTER
    add(c._tc.get_or_add_tcPr(),'shd',fill=bg)
    p=c.paragraphs[0]
    p.paragraph_format.space_after=Pt(0);p.paragraph_format.space_before=Pt(0)
    p.paragraph_format.line_spacing=1.04
    add(p._p.get_or_add_pPr(),"snapToGrid",val=0)
    if center:p.alignment=Align.CENTER
    ink(p.add_run(txt),sz,fg,b)
    return p
def rowheight(r,h):
    r.height_rule=WD_ROW_HEIGHT_RULE.AT_LEAST;r.height=Pt(h)

ink_color = '162C4A'
teal = '16685A'
light = 'F4F7FB'
blue = '2656C5'
pale = 'DFECFF'
by_key = {record[0]:record for record in quick}
schemes = ('标准版', '华新版')

def picture(c, name, width):
    p = write(c, '', bg=light, center=True)
    p.paragraph_format.line_spacing = 1
    p.add_run().add_picture(name + '.png', width=Pt(width))
    return p

def header(tab, labels, selected=True):
    first = tab.rows[0]
    add(first._tr.get_or_add_trPr(), 'tblHeader')
    rowheight(first, 24)
    for i, (c, label) in enumerate(zip(first.cells, labels)):
        active = selected and i == 3
        write(c, label, 9.5, 'FFFFFF', True, blue if active else ink_color, True)

def compare(row, record, alternate, home=False):
    key, title, base, walsin, hint = record
    shade = light if alternate else 'FFFFFF'
    cols = row.cells
    size = 10.3 if home else 9.2
    write(cols[0], title, size, ink_color, True, shade, True)
    for i, val in enumerate((base, walsin), 1):
        if key == 'color-primary':
            write(cols[i], val, 9.6, 'FFFFFF', True, val[1:], True)
        else:
            write(cols[i], val, size if len(val) < 12 else 8.6, ink_color, False, shade, True)
    write(cols[3], '', size, blue, True, pale, True)
    if not home and len(hint) > 12 and '，' in hint:
        hint = hint.replace('，', '\n', 1)
    write(cols[4], hint, 9.4 if home else 9, '405A76', False, shade, True)

def cover():
    paragraph('企业界面选型单', 22, ink_color, True, after=4, title='Title')
    paragraph('对照两套列表样式（模拟数据）。只填浅蓝格，选好方案即可交回。', 11, after=11)
    choices = table([272.5, 272.5], 3)
    for r, height in zip(choices.rows, (26, 146, 24)):
        rowheight(r, height)
    for i, label in enumerate(schemes):
        desc = '紧凑排列，适合逐行核对' if i else '留白更宽，适合日常阅读'
        write(choices.cell(0, i), label + '    ' + desc, 10.6, 'FFFFFF', True,
              by_key['color-primary'][2+i][1:], True)
        picture(choices.cell(1, i), 'theme-walsin' if i else 'theme-base', 260)
        caption = '输入框 ' + by_key['form-height'][2+i] + '   ·   列表每行 ' + by_key['table-row-height'][2+i]
        write(choices.cell(2, i), caption, 10, '405A76', True, light, True)

    paragraph('填写我的选择', 14.5, ink_color, True, before=12, after=4, title='Heading 1')
    paragraph('要选华新版，把「我的选择」下方的标准版改成华新版。下面八项只填想改的，留空沿用所选方案。', 10.2, after=8)
    tab = table([90, 73, 73, 91, 218], 2+len(quick))
    header(tab, ['项目', *schemes, '我的选择', '怎么选'])
    rowheight(tab.rows[1], 27)
    for i,text in enumerate(('采用方案', *schemes, '标准版', '在左侧浅蓝格填标准版或华新版')):
        write(tab.cell(1, i), text, 10.6 if i == 3 else 9.8, blue if i == 3 else ink_color,
              True, pale if i == 3 else 'EDF2F9', True)
    for i, rec in enumerate(quick):
        rowheight(tab.rows[i+2], 25)
        compare(tab.rows[i+2], rec, i % 2, True)
    paragraph('尺寸填数字即可。主色可填松石绿、标准蓝、华新蓝或六位色值。上图展示原方案，填写后不变。', 9.6, before=6, after=9)
    demo = table([76, 103, 107, 103, 156], 1)
    rowheight(demo.rows[0], 31)
    for i,text in enumerate(('填写示例','方案选华新版','主色填松石绿','列表行高填 40','其余留空，沿用华新版')):
        write(demo.cell(0,i), text, 9.6, 'FFFFFF' if i == 2 else teal, True,
              teal if i == 2 else 'E6F4F0', True)
    paragraph('保存为 .docx 后交回即可。', 11.5, ink_color, True, before=11, after=3)
    paragraph('如需单独调整导航、字号或阴影，可继续填写后面的细调页。技术附录无需填写。', 10, after=0)

def details(index, page):
    count = sum(len(g['rows']) for g in page['groups'])
    paragraph('细调样式    /    %02d    %s' % (index+1, page['title']), 17, ink_color,
              True, after=6, title='Heading 1', split=True)
    paragraph(page['help'], 11, after=4)
    paragraph('只填浅蓝格，留空沿用首页方案。也可填「标准版」或「华新版」，单独采用该项的示例值。', 10, after=10)
    tab = table([85, 67, 67, 59, 124, 143], count+1)
    header(tab, ['项目', *schemes, '我的选择', '填写参考', '标准版实拍'])
    pos = 1
    for g in page['groups']:
        first = pos
        # In the table and tree samples a small number of values share a tall preview.
        img = Image.from_file(g['image']+'.png')
        min_height = (128 * img.px_height / img.px_width + 28) / len(g['rows'])
        for rec in g['rows']:
            rowheight(tab.rows[pos], max(min_height, min(55, 532 / count)))
            compare(tab.rows[pos], rec, pos % 2 == 0)
            pos += 1
        box = tab.cell(first, 5)
        if pos > first+1:
            box = box.merge(tab.cell(pos-1, 5))
            box.text = ''
        picture(box, g['image'], 128)
        p = box.add_paragraph()
        p.alignment = Align.CENTER
        p.paragraph_format.space_before = Pt(3)
        p.paragraph_format.space_after = Pt(0)
        ink(p.add_run(g['title']), 8.8, quiet)
    paragraph('核对效果', 12, ink_color, True, before=12, after=4, title='Heading 2')
    paragraph(page['check'], 10.3, after=0)

def appendix_pair(number, groups):
    paragraph('技术附录    /    %02d' % number, 17, ink_color, True, after=4, title='Heading 1', split=True)
    if number == 1:
        cap = table([460, 85], 1)
        rowheight(cap.rows[0], 21)
        write(cap.cell(0,0), '以下为两套方案的原始参数，供实施人员核对。无需填写。', 10, ink_color, False, light)
        write(cap.cell(0,1), 'WL-UI/2', 9.5, quiet, False, light, True)
    else:
        paragraph('两套方案的原始参数，供实施人员核对。无需填写。', 10, after=0)
    total = sum(len(g['rows']) for g in groups)
    for g in groups:
        paragraph(g['title'], 11.6, ink_color, True, before=7, after=4, title='Heading 2')
        tab = table([125, 84, 134, 134, 34, 34], len(g['rows'])+1)
        header(tab, ['参数标识', '项目', *schemes, '标准', '华新'], False)
        for i,(key,name,base,walsin) in enumerate(g['rows']):
            shade = light if i % 2 else 'FFFFFF'
            row = tab.rows[i+1]
            rowheight(row, min(28, 510/total))
            cols = row.cells
            write(cols[0], key, 8.8, quiet, False, shade)
            write(cols[1], name, 8.8, ink_color, False, shade, True)
            for j, val in enumerate((base, walsin)):
                write(cols[2+j], val, 9, ink_color, False, shade, len(val)<22)
                write(cols[4+j], '', bg=val[1:] if val.startswith('#') and len(val)==7 else shade)

ft = sec.footer.paragraphs[0]
ft.alignment = Align.RIGHT
ft.paragraph_format.space_before = Pt(0)
ft.paragraph_format.space_after = Pt(0)
ink(ft.add_run('企业界面选型单      /      '), 9, quiet)
add(ft._p, 'fldSimple', instr='PAGE')
cover()
for i, section in enumerate(pages):
    details(i, section)
for i in range(0, len(appendix), 2):
    appendix_pair(i // 2 + 1, appendix[i:i+2])
doc.core_properties.title = '企业界面选型单'
doc.core_properties.author = 'WL UI'
doc.save('base.docx')
