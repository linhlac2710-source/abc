import sys
sys.path.insert(0,'.reportlibs')
from docx import Document
from docx.shared import Pt,Mm,RGBColor
from docx.oxml import OxmlElement as O
from docx.oxml.ns import qn
from pathlib import Path
from html import escape
d=Document()
s=d.sections[0]
s.page_width=Mm(210);s.page_height=Mm(297)
s.left_margin=Mm(27);s.right_margin=Mm(20);s.top_margin=Mm(21);s.bottom_margin=Mm(20)
style=d.styles['Normal'];style.font.name='Times New Roman';style.font.size=Pt(13)
s.different_first_page_header_footer=True
f=s.footer.paragraphs[0];f.alignment=1
e=O('w:fldSimple');e.set(qn('w:instr'),'PAGE');f._p.append(e)
pages=Path('report-src.txt').read_text(encoding='utf-8-sig').strip().split('\n@\n')
toc=['#Mục lục','+Danh mục hình ảnh và bảng biểu|3']
fig=['#Danh mục hình ảnh'];tab=['#Danh mục bảng biểu']
for i,page in enumerate(pages,4):
 for l in page.splitlines():
  if l.startswith('!'):(fig if l.startswith('!H') else tab).append('+'+l[1:]+'|'+str(i))
  if l.startswith('#') and (l.startswith(('#Chương','#Tài','##1.','##2.','##3.','##4.'))):toc.append('+'+l.strip('#')+'|'+str(i))
cover="""*ĐẠI HỌC QUỐC GIA HÀ NỘI
*TRƯỜNG ĐẠI HỌC CÔNG NGHỆ
~
~
%BÁO CÁO DỰ ÁN CÔNG NGHỆ
=Ngành Khoa học máy tính
~
~
%XÂY DỰNG HỆ THỐNG
%LỚP HỌC THÔNG MINH
=SMART CLASSROOM
~
~
&Người thực hiện         ..........................................................
&Mã sinh viên               ..........................................................
&Lớp                             ..........................................................
&Giảng viên hướng dẫn ..........................................................
~
~
~
*HÀ NỘI – 2026"""
h="""<!doctype html><meta charset=utf-8><style>@page{size:A4;margin:0}body{margin:0;font:13.5pt 'Times New Roman';color:#141b23}section{position:relative;box-sizing:border-box;height:297mm;padding:22mm 20mm 19mm 27mm;break-after:page}section:first-child:before{content:'';position:absolute;inset:14mm;border:4px double #173957}footer{position:absolute;bottom:10mm;left:50%}p{margin:0}table{border-collapse:collapse;width:100%;table-layout:fixed;margin:8pt 0}td{font-size:12.5pt;border:1px solid #8194a5;padding:6pt}tr:first-child{background:#e3edf5;font-weight:bold}</style>"""
for n,page in enumerate([cover,'\n'.join(toc),'\n'.join(fig+['~']+tab+['~','#Danh mục chữ viết tắt','|Ký hiệu|Ý nghĩa','|API|Giao diện lập trình ứng dụng','|JWT|Mã xác thực JSON Web Token','|QR|Mã phản hồi nhanh','|RAG|Sinh câu trả lời có hỗ trợ truy xuất tài liệu','|JSONB|Kiểu dữ liệu JSON nhị phân trong PostgreSQL','!Các thuật ngữ sử dụng trong báo cáo'])]+pages,1):
 h+='<section>'
 first=True
 table=None
 for l in page.splitlines():
  k=l[0];v=l.lstrip('#') if k=='#' else l[1:] if k in '!+%*=&~' else l
  if k in '|>':
   cells=l[1:].split('|')
   if k=='>':cells=[x+(' →' if j<len(cells)-1 else '') for j,x in enumerate(cells)]
   if table is None:
    table=d.add_table(rows=0,cols=len(cells));table.style='Table Grid';h+='<table>'
   row=table.add_row();h+='<tr>'
   for c,t in zip(row.cells,cells):
    p=c.paragraphs[0];p.paragraph_format.space_after=Pt(3);p.paragraph_format.space_before=Pt(3);p.alignment=1 if k=='>' else 0
    r=p.add_run(t);r.font.size=Pt(11.5);r.bold=len(table.rows)==1
    if r.bold:
     sh=O('w:shd');sh.set(qn('w:fill'),'E3EDF5');c._tc.get_or_add_tcPr().append(sh)
    h+='<td>'+t+'</td>'
   h+='</tr>'
   if k=='>':table=None;h+='</table>'
   continue
  if table is not None:h+='</table>';table=None
  size={'#':14 if l.startswith('##') else 18,'%':20,'*':15,'!':12,'+':12,'~':18}.get(k,13.5)
  center=k in '=%*!~' or (k=='#' and n<=3)
  bold=k in '#%*=' or (k=='+' and v.startswith(('Chương','Tài','Danh')))
  gap=2 if k=='+' else 8 if n!=1 else 13
  p=d.add_paragraph();p.paragraph_format.page_break_before=first and n>1;first=False;p.alignment=1 if center else 0 if k in '#+&' else 3
  pf=p.paragraph_format;pf.space_after=Pt(gap);pf.line_spacing=1.15 if n<=3 else 1.32
  if k=='#':
   a=O('w:outlineLvl');a.set(qn('w:val'),str(l.count('#')-1));p._p.get_or_add_pPr().append(a)
  if k=='+':
   from docx.enum.text import WD_TAB_ALIGNMENT,WD_TAB_LEADER
   pf.tab_stops.add_tab_stop(Mm(161),WD_TAB_ALIGNMENT.RIGHT,WD_TAB_LEADER.DOTS)
   v=v.replace('|','\t')
  if k=='&':pf.left_indent=Mm(21)
  r=p.add_run(v);r.font.size=Pt(size);r.bold=bold;r.italic=k=='!'
  if k=='#':r.font.color.rgb=RGBColor.from_string('183955')
  z=escape(v) or '&nbsp;'
  if k=='+':z=z.replace('\t','<span style="flex:1;border-bottom:1px dotted #aaa;margin:0 6pt 3pt"></span>')
  css='display:flex;' if k=='+' else 'white-space:pre;margin-left:22mm;' if k=='&' else ''
  css+='text-align:'+('center' if center else 'left' if k=='#' else 'justify')+';'
  css+=('font-weight:bold;' if bold else '')+('font-style:italic;' if k=='!' else '')+('color:#183955;' if k=='#' else '')
  h+=f'<p style="{css}font-size:{size if n<=3 or k in "#!" else 14}pt;line-height:{1.17 if n<=3 else 1.55};margin-bottom:{gap}pt">{z}</p>'
 h+=(f'<footer>{n}</footer>' if n>1 else '')+'</section>'
d.save('Smart-Classroom.docx')
Path('report.html').write_text(h,encoding='utf8')
print(len(pages),len(toc))

