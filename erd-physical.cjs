const {chromium}=require('C:/Users/Admin/.agents/skills/huashu-design/node_modules/playwright'),fs=require('fs');
const {cols,keys}=require('./erd-schema.json'), tables=Object.groupBy(cols,c=>c.table_name);
let s='<svg xmlns="http://www.w3.org/2000/svg" width="1740" height="2460" viewBox="0 0 1740 2460"><rect width="1740" height="2460" fill="#fff"/>';
const b='#174a86',g='#006950',k='#203750',p='#714394',gray='#526276';
function t(x,y,v,size=19,c=k,w=400,a='start'){s+='<text font-family="Arial" x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+c+'" font-weight="'+w+'" text-anchor="'+a+'">'+v+'</text>'}
function path(d,c){s+='<path fill="none" stroke="'+c+'" stroke-width="3" d="'+d+'"/>'}
function dot(x,y,c){s+='<circle r="5" cx="'+x+'" cy="'+y+'" fill="'+c+'"/>'}
let count=0;
function box(n,x,y,c){let rows=tables[n],h=rows.length*24+55;
s+='<rect x="'+x+'" y="'+y+'" width="440" height="'+h+'" rx="9" fill="#f6f8fb" stroke="'+c+'" stroke-width="2"/><path fill="'+c+'" d="M'+x+' '+(y+42)+'v-33q0-9 9-9h422q9 0 9 9v33Z"/>';t(x+15,y+29,n,23,'white',700);
rows.forEach((r,i)=>{let f=r.column_name,tag=keys.find(a=>a.tbl===n&&a.def.includes('('+f+')')&&/^(PRIMARY|FOREIGN)/.test(a.def))?.def.slice(0,1);if(tag==='F')count++;
let yy=y+67+24*i;if(tag)t(x+12,yy,tag+'K',16,c,700);t(x+52,yy,f+(r.is_nullable==='YES'?' ?':''),18,k,tag?700:400);t(x+427,yy,({'character varying':'varchar','double precision':'float8','timestamp without time zone':'timestamp','timestamp with time zone':'timestamptz'})[r.data_type]||r.data_type,16,gray,400,'end')})}
t(90,55,'SMART CLASSROOM    /    POSTGRESQL    /    public',23,g,700);
t(90,116,'Sơ đồ quan hệ cơ sở dữ liệu',47,k,700);t(1650,111,'19 bảng    ·    144 cột    ·    24 khóa ngoại',24,k,600,'end');
const L=90,M=650,R=1210;
box('lecturers',L,195,k);box('users',M,160,k);box('students',R,195,g);
box('classes',L,500,b);box('class_assignment_requests',M,500,k);box('enrollments',R,500,g);
function edge(x,y,X,c,l='1',r='N'){path('M'+x+' '+y+'H'+X,c);t(x+9,y-8,l,17,c,700);t(X-9,y-8,r,17,c,700,'end')}
edge(530,260,650,k,'0..1','1');edge(1090,260,1210,k,'1','0..1');
function vert(x,y,Y,c){path('M'+x+' '+y+'V'+Y,c);t(x+9,y+20,'1',17,c,700);t(x+9,Y-8,'N',17,c,700)}
vert(300,346,500,k);vert(860,431,500,k);edge(530,579,650,b);
path('M90 552H38V2070',b);t(59,544,'1',17,b,700);
path('M1650 265H1702V1745',g);t(1665,255,'1',17,g,700);
path('M1450 370V452H1150V1780',g);t(1460,393,'1',17,g,700);
function left(y){dot(38,y,b);path('M38 '+y+'H90',b);t(65,y-8,'N',17,b,700)}
function right(y){dot(1702,y,g);path('M1702 '+y+'H1650',g);t(1661,y-8,'N',17,g,700)}
function mid(y){dot(1150,y,g);path('M1150 '+y+'H1090',g);t(1100,y-8,'N',17,g,700)}
function across(y,Y){dot(38,y,b);path('M38 '+y+'H1139q11 -21 22 0H1181V'+Y+'H1210',b);t(1188,Y-8,'N',16,b,700)}
path('M530 805H1139q11 -21 22 0H1181V615H1210',b);t(542,797,'1',17,b,700);t(1188,607,'N',16,b,700);right(565);
let rows=[['assignments','submissions','grades',895],['attendance_sessions','attendance_records','learning_analytics',1210],['quizzes','quiz_results','learning_recommendations',1660]];
rows.forEach(([a,m,r,y],i)=>{box(a,L,y,b);box(m,M,y,p);box(r,R,y,g);left(y+85);mid(y+120);right(y+85);edge(530,y+85,650,p,i===2?'0..1':'1');across(y-32,y+120)});
dot(38,1641,b);path('M38 1641H870V1660',b);t(880,1657,'N',17,b,700);
box('schedules',L,2030,b);left(2070);box('smart_classroom_state',M,2030,gray);box('alembic_version',M,2182,gray);box('db_health_check',R,2060,gray);
path('M90 2292H1650','#ccd7e0');t(90,2333,'PK  Khóa chính     •     FK  Khóa ngoại     •     ?  Cho phép NULL     •     N  Nhiều     •     0..1  Tối đa một',23,k,700);
t(90,2380,'Đường xanh lam nối đến classes, đường xanh lục nối đến students. Đường giao nhau không có chấm là hai quan hệ độc lập.',21);
t(90,2421,'Nguồn: PostgreSQL, schema public. Ba bảng màu xám không có khóa ngoại. Các trường bên trong JSONB không được tách thành bảng.',20,gray);
s+='</svg>';if(count!==24)throw Error(count);fs.writeFileSync('ERD-PostgreSQL.svg',s);
(async()=>{let browser=await chromium.launch({channel:'chrome'});let page=await browser.newPage({viewport:{width:1740,height:2460},deviceScaleFactor:2});await page.setContent('<style>body{margin:0}svg{display:block}</style>'+s);await page.screenshot({path:'ERD-PostgreSQL.png'});await page.pdf({path:'ERD-PostgreSQL.pdf',width:'1740px',height:'2460px',printBackground:true});await page.addStyleTag({content:'svg{width:870px;height:1230px}'});await page.screenshot({path:'erd-db-preview.png',scale:'css',clip:{x:0,y:0,width:870,height:1230}});await browser.close()})()

