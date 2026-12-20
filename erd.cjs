const {chromium}=require('C:/Users/Admin/.agents/skills/huashu-design/node_modules/playwright'),fs=require('fs');
const blue='#174780',teal='#006d65',ink='#152f49',purple='#66459a';
let s='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1610" viewBox="0 0 1200 1610"><rect width="1200" height="1610" fill="white"/>';
function txt(x,y,v,z=20,c=ink,w=400,a='start'){s+='<text x="'+x+'" y="'+y+'" font-family="Arial" font-size="'+z+'" font-weight="'+w+'" fill="'+c+'" text-anchor="'+a+'">'+v+'</text>'}
function line(d,c){s+='<path d="'+d+'" stroke="'+c+'" stroke-width="3" fill="none"/>'}
function box(x,y,title,key,fields,c){s+='<rect x="'+x+'" y="'+y+'" width="398" height="133" rx="10" fill="#f7f9fc" stroke="'+c+'" stroke-width="2"/><path fill="'+c+'" d="M'+x+' '+(y+43)+'v-33q0-10 10-10h378q10 0 10 10v33Z"/>';txt(x+16,y+30,title,23,'white',700);txt(x+16,y+74,key+'  ·  id',20,c,700);fields.split('|').forEach((f,i)=>txt(x+16,y+100+24*i,f,19))}
function link(x,X,y,c,l='1',r='N'){line('M'+x+' '+y+'H'+X,c);txt(x+12,y-8,l,18,c,700);txt(X-12,y-8,r,18,c,700,'end')}
txt(58,53,'SMART CLASSROOM     /     MÔ HÌNH DỮ LIỆU',19,teal,700);
txt(56,109,'Sơ đồ thực thể – liên kết mức logic',44,ink,700);
txt(58,146,'15 thực thể chính của hệ thống lớp học thông minh',24);
const a=136,b=666;
box(a,184,'Lớp học phần','classes','lecturer_id  ·  class_code|name  ·  semester  ·  credits',blue);
box(b,184,'Người dùng','users','full_name  ·  email  ·  role|student_code  ·  lecturer_code',teal);
link(534,666,260,ink,'N','1');txt(600,230,'Giảng dạy',17,ink,600,'middle');
line('M136 252H66V1390',blue);line('M1064 252H1134V1390',teal);
txt(85,242,'1',19,blue,700);txt(1100,242,'1',19,teal,700);
let rows=[
['Lịch học','schedules','class_id  ·  room  ·  building|class_code  ·  lecturer_name','Đăng ký lớp','enrollments','class_id  ·  student_id|status  ·  enrolled_at'],
['Phiên điểm danh','attendanceSessions','class_id  ·  title|start_time  ·  expires_at','Kết quả điểm danh','attendanceRecords','session_id  ·  student_id|check_in_time  ·  status'],
['Bài kiểm tra','quizzes','class_id  ·  title|total_points  ·  due_at','Kết quả kiểm tra','quizResults','quiz_id?  ·  class_id  ·  student_id|topic'],
['Bài tập','assignments','class_id  ·  lesson_id? |title  ·  description','Bài nộp','submissions','assignment_id  ·  student_id|content  ·  submitted_at'],
['Điểm thành phần','gradeRecords','class_id  ·  student_id|component  ·  score','Phân tích bài làm','aiAnalyses','submission_id  ·  assignment_id|requested_by  ·  status'],
['Bài giảng','lessons','class_id  ·  title|content  ·  sort_order  ·  status','Tài liệu bài giảng','lessonDocuments','lesson_id  ·  class_id|file_name  ·  file_type']];
function branch(y,left=true){let x=left?66:1134,c=left?blue:teal;line('M'+x+' '+y+'h'+(left?70:-70),c);s+='<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+c+'"/>';txt(left?108:1078,y-8,'N',18,c,700)}
rows.forEach((r,i)=>{let y=366+i*157;box(a,y,...r.slice(0,3),blue);box(b,y,...r.slice(3),i==4?purple:i==5?blue:teal);branch(y+68);if(i<5)branch(y+68,false);if([1,2,3,5].includes(i))link(534,666,y+68,ink,i==2?'0..1':'1')});
line('M66 337H600V417H666',blue);txt(633,408,'N',18,blue,700);
line('M1134 974H602V1062H534',teal);txt(549,1051,'N',18,teal,700);
line('M870 970V994',purple);txt(882,989,'1 → N',16,purple,700);
box(401,1323,'Hội thoại với trợ lý AI','aiConversations','class_id  ·  user_id  ·  lesson_id?|scope_type  ·  title',purple);
line('M66 1390H401',blue);line('M799 1390H1134',teal);txt(368,1380,'N',18,blue,700);txt(815,1380,'N',18,teal,700);
line('M58 1483H1142','#dae4ef');txt(58,1520,'1  Một     N  Nhiều     0..1  Không hoặc một     ?  Trường tùy chọn',21,ink,700);
txt(58,1555,'Đường xanh lam nối với lớp học phần, đường xanh lục nối với người dùng.',20);
txt(58,1586,'Nguồn: server.ts · DatabaseState. Sơ đồ lược chọn thuộc tính và các quan hệ chính trong dữ liệu JSONB.',19);
s+='</svg>';fs.writeFileSync('ERD-Smart-Classroom.svg',s);
(async()=>{let browser=await chromium.launch({channel:'chrome'});let p=await browser.newPage({viewport:{width:1200,height:1610},deviceScaleFactor:2});await p.setContent('<style>body{margin:0}svg{display:block}</style>'+s);await p.screenshot({path:'ERD-Smart-Classroom.png'});await p.screenshot({path:'erd-preview.png',scale:'css'});await browser.close()})()
