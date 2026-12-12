import { schema, transaction } from './db.js'

export const LOAD_ROWS = 100_000

// Stable primary keys let the verifier calculate expected rows without querying the API.
export function seed(db, mode = 'demo') {
  if (!['demo', 'load'].includes(mode)) throw new Error('Unknown fixture')
  return transaction(db, () => {
    schema(db)
    const previous = db.prepare('SELECT name FROM dataset').get()
    if (previous) {
      if (previous.name !== mode) throw new Error('Refusing to mix demo and load data')
      return false
    }
    db.exec(`
      INSERT INTO tenants VALUES ('East','Australia/Sydney'),('West','Australia/Perth');
      INSERT INTO admins VALUES ('alice@east.test','East'),('bob@west.test','West');
      INSERT INTO courses VALUES ('East','E1','Safety 101'),('West','W1','Safety 101'),
        ('East','E2','First Aid');
      INSERT INTO learners SELECT id,1,'Alex Lee' FROM tenants;
      INSERT INTO learners SELECT id,2,'Bo Lin' FROM tenants;
      INSERT INTO learners SELECT id,3,'Chen Yu' FROM tenants;
      INSERT INTO learners VALUES ('East',4,'Dana Wu');
      INSERT INTO enrollments SELECT tenant,substr(tenant,1,1)||'1',id,id!=2 FROM learners WHERE id<=3;
      INSERT INTO enrollments VALUES ('East','E2',4,1);
    `)
    if (mode === 'demo') {
      db.exec(`INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date) VALUES
        ('East','E1',3,'E-001','2026-01-10T13:30:00Z','2026-01-11'),
        ('West','W1',3,'W-001','2026-01-10T13:30:00Z','2026-01-10')`)
    } else {
      db.exec(`
        INSERT INTO courses VALUES ('East','EL','Safety 101');
        INSERT INTO learners
          WITH RECURSIVE seq(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM seq WHERE i+1<${LOAD_ROWS})
          SELECT 'East',i+100,printf('User%03d',i%100) FROM seq;
        INSERT INTO enrollments SELECT tenant,'EL',id,1 FROM learners WHERE tenant='East' AND id>=100;
        INSERT INTO certificates(id,tenant,course,learner,serial,issued_at,local_date)
          SELECT id-99,tenant,'EL',id,printf('LOAD-%06d',id-100),'2026-01-10T13:30:00Z','2026-01-11'
          FROM learners WHERE tenant='East' AND id>=100;
        INSERT INTO certificates(tenant,course,learner,serial,issued_at,local_date)
          VALUES ('West','W1',3,'WEST-LOAD-001','2026-01-10T13:30:00Z','2026-01-10');
      `)
    }
    db.exec(`
      INSERT INTO operations
        SELECT 'initial-'||c.tenant,c.tenant,a.email,c.course,'initial','seed',
          json_object('source','fixture','issued',count(*))
        FROM certificates c JOIN admins a ON c.tenant=a.tenant GROUP BY c.tenant,c.course;
      INSERT INTO audit
        SELECT c.tenant,c.id,a.email,'ISSUE',c.issued_at,'initial-'||c.tenant
        FROM certificates c JOIN admins a ON a.tenant=c.tenant;
    `)
    db.prepare('INSERT INTO dataset VALUES (1,?)').run(mode)
    return true
  })
}
