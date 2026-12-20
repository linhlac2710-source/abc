import express from 'express';
import { randomBytes } from 'node:crypto';

type DemoUserLookup = (
  username: string,
  password: string,
  role?: string,
) => { id: number; role: 'ADMIN' | 'LECTURER' | 'STUDENT' } | null;

export function protectDemo(app: express.Express, findDemoUser: DemoUserLookup) {
  const sensitive = [process.env.GEMINI_API_KEY, process.env.DATABASE_URL,
    process.env.SC_TEACHER, process.env.SC_STUDENT, process.env.SC_ADMIN].filter((s): s is string => !!s);
  app.set('json replacer', (_key: string,value: unknown) => {
    if (typeof value !== 'string') return value;
    return sensitive.reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),value);
  });
  if ([process.env.SC_ADMIN, process.env.SC_TEACHER, process.env.SC_STUDENT]
    .some((password) => !password || password.length < 20)) {
    throw new Error('Missing credentials');
  }
  const sessions = new Map<string, {
    id: number;
    role: 'ADMIN' | 'LECTURER' | 'STUDENT';
    until: number;
  }>();
  app.use((req,res,next) => {
    res.set('X-Content-Type-Options','nosniff').set('X-Frame-Options','DENY')
      .set('Referrer-Policy','no-referrer').set('X-Robots-Tag','noindex');
    if (req.headers.origin && ![
      'https://'+req.headers.host,
      'http://127.0.0.1:'+process.env.PORT,
      'http://localhost:'+process.env.PORT,
    ].includes(req.headers.origin))
      return res.sendStatus(403);
    next();
  });
  app.use('/api', (_req,res,next) => { res.set('Cache-Control','no-store'); next(); });
  app.post('/api/auth/login', express.json({limit:'4kb'}), (req,res) => {
    const { username,password,role } = req.body || {};
    const normalizedRole = role ? String(role).toUpperCase() : undefined;
    const account = findDemoUser(String(username || ''), String(password || ''), normalizedRole);
    if (!account) return res.status(401).json({detail:'Invalid demo login'});
    const token = randomBytes(32).toString('hex');
    sessions.set('Bearer '+token,{
      id:account.id,
      role:account.role,
      until:Date.now()+4*3600000,
    });
    res.json({access_token:token,token_type:'bearer'});
  });
  app.use('/api',(req,res,next) => {
    const session = sessions.get(req.headers.authorization || '');
    if (!session || session.until <= Date.now()) return res.sendStatus(401);
    const p = req.path.toLowerCase();
    if (/%|\\|\/\//.test(p) || (session.role !== 'ADMIN' && /^\/(users|admin)(\/|$)/.test(p)) ||
      (p.startsWith('/auth/') && !['/auth/me', '/auth/change-password'].includes(p))) return res.sendStatus(403);
    if (session.role === 'STUDENT' && req.method !== 'GET' &&
        !/^\/(auth\/change-password|attendance\/sessions\/\d+\/(qr-)?check-in|assignments\/\d+\/submit(-pdf)?|classes\/join|ai\/chat|quizzes\/\d+\/submit)$/.test(p))
      return res.sendStatus(403);
    req.headers.authorization = 'Bearer user-'+session.id;
    next();
  });
}
