const db = require('./db');

const insert = db.prepare(`
  INSERT INTO students (
    reg_number, name, father_name, mother_name, father_nic,
    father_occupation, mother_occupation, gender, date_of_birth,
    allergy, previous_school, class_id, roll_number,
    monthly_fee, status, admission_date
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
`);

const getClass = db.prepare('SELECT id FROM classes WHERE name = ?');

const students = [
  { reg:'IIUI-2024-001', name:'Ali Hassan',    father:'Muhammad Hassan', mother:'Sadia Hassan',   nic:'42101-1234567-1', fOcc:'Teacher',     mOcc:'Housewife', gender:'Male',   dob:'2020-03-15', cls:'Reception', roll:'01', fee:2500, date:'2024-04-01' },
  { reg:'IIUI-2024-002', name:'Fatima Hassan', father:'Muhammad Hassan', mother:'Sadia Hassan',   nic:'42101-1234567-1', fOcc:'Teacher',     mOcc:'Housewife', gender:'Female', dob:'2018-07-22', cls:'Reception', roll:'02', fee:2500, date:'2024-04-01' },
  { reg:'IIUI-2024-003', name:'Usman Tariq',   father:'Tariq Mehmood',   mother:'Nazia Tariq',    nic:'42201-9876543-2', fOcc:'Engineer',    mOcc:'Housewife', gender:'Male',   dob:'2019-11-05', cls:'Grade 1',   roll:'01', fee:3000, date:'2024-04-01' },
  { reg:'IIUI-2024-004', name:'Ayesha Malik',  father:'Malik Akhtar',    mother:'Rubina Malik',   nic:'35202-7654321-3', fOcc:'Shopkeeper',  mOcc:'Teacher',   gender:'Female', dob:'2019-04-18', cls:'Grade 1',   roll:'02', fee:3000, date:'2024-04-01' },
  { reg:'IIUI-2023-005', name:'Bilal Ahmed',   father:'Ahmed Khan',      mother:'Samina Ahmed',   nic:'42301-1122334-4', fOcc:'Doctor',      mOcc:'Doctor',    gender:'Male',   dob:'2015-06-10', cls:'Grade 5',   roll:'01', fee:4000, date:'2023-03-15' },
  { reg:'IIUI-2023-006', name:'Zainab Raza',   father:'Raza Hussain',    mother:'Mariam Raza',    nic:'42401-5566778-5', fOcc:'Businessman', mOcc:'Housewife', gender:'Female', dob:'2015-09-30', cls:'Grade 5',   roll:'02', fee:4000, date:'2023-03-15' },
  { reg:'IIUI-2022-007', name:'Omar Farooq',   father:'Farooq Ahmed',    mother:'Nasreen Farooq', nic:'42501-9988776-6', fOcc:'Lawyer',      mOcc:'Housewife', gender:'Male',   dob:'2012-01-20', cls:'Grade 8',   roll:'01', fee:5000, date:'2022-01-10' },
  { reg:'IIUI-2022-008', name:'Hira Farooq',   father:'Farooq Ahmed',    mother:'Nasreen Farooq', nic:'42501-9988776-6', fOcc:'Lawyer',      mOcc:'Housewife', gender:'Female', dob:'2013-08-14', cls:'Grade 8',   roll:'02', fee:5000, date:'2022-01-10' },
  { reg:'IIUI-2021-009', name:'Saad Iqbal',    father:'Iqbal Hussain',   mother:'Tahira Iqbal',   nic:'42601-3344556-7', fOcc:'Professor',   mOcc:'Housewife', gender:'Male',   dob:'2009-05-03', cls:'Grade 10',  roll:'01', fee:6000, date:'2021-02-01' },
  { reg:'IIUI-2021-010', name:'Madiha Iqbal',  father:'Iqbal Hussain',   mother:'Tahira Iqbal',   nic:'42601-3344556-7', fOcc:'Professor',   mOcc:'Housewife', gender:'Female', dob:'2010-11-19', cls:'Grade 10',  roll:'02', fee:6000, date:'2021-02-01' },
];

let added = 0;
let failed = 0;

for (const s of students) {
  const found = getClass.get(s.cls);
  if (!found) {
    console.log('Class not found:', s.cls);
    failed++;
    continue;
  }
  try {
    insert.run(
      s.reg, s.name, s.father, s.mother, s.nic,
      s.fOcc, s.mOcc, s.gender, s.dob,
      null, null,
      found.id, s.roll, s.fee, s.date
    );
    console.log('Added:', s.name);
    added++;
  } catch(e) {
    console.log('Failed:', s.name, '-', e.message);
    failed++;
  }
}

console.log('Done. Added:', added, '| Failed:', failed);