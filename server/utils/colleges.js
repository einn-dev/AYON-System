/* ─────────────────────────────────────────────────────────────
   Colleges and the departments under each one: the server's copy of
   client/src/data/Colleges.js. Keep the two lists the same.

   AYON matches these names exactly to find who endorses a researcher's
   submissions, so a college or department typed by hand (or sent straight
   to the server) that is not on the list would have no Chairperson,
   Coordinator or Dean, and the college steps would be skipped.
   ───────────────────────────────────────────────────────────── */
const COLLEGE_DEPARTMENTS = {
  "College of Agriculture": [
    "Agribusiness Management Department",
    "Agricultural Education and Extension Department",
    "Animal Science Department",
    "Plant Science Department",
  ],
  "College of Business Administration and Accountancy": [
    "Accountancy Department",
    "Economics Department",
    "Management Department",
    "Marketing Department",
  ],
  "College of Education": [
    "Elementary Education Department",
    "Home Economics Department",
    "Secondary Education Department",
  ],
  "College of Engineering": [
    "Agricultural Engineering Department",
    "Chemical Engineering Department",
    "Civil Engineering Department",
    "Electrical Engineering Department",
    "Mechanical Engineering Department",
  ],
  "College of Fisheries and Aquatic Sciences": [
    "Fisheries Department",
    "Fisheries Technology",
  ],
  "College of Forestry and Environmental Studies": [
    "Environmental Studies Department",
    "Forestry Department",
  ],
  "College of Health Sciences": [
    "Midwifery Department",
    "Nursing Department",
  ],
  "College of Hospitality and Tourism Management": [
    "Hospitality Management Department",
    "Tourism Management Department",
  ],
  "College of Information and Computing Sciences": [
    "Department of Computing Sciences",
    "Department of Information Sciences",
  ],
  "College of Law": [
    "Law Department",
  ],
  "College of Medicine": [
    "Medicine Department",
  ],
  "College of Natural Sciences and Mathematics": [
    "Biology Department",
    "Chemistry Department",
    "Mathematics Department",
    "Physics Department",
  ],
  "College of Public Affairs": [
    "Community Development Department",
    "Public Administration Department",
    "Social Work Department",
  ],
  "College of Social Sciences and Humanities": [
    "Communication & Media Studies Department",
    "English Department",
    "Filipino Department",
    "History Department",
    "Library & Information Science Department",
    "Philosophy Department",
    "Political Science Department",
    "Psychology Department",
    "Sociology Department",
  ],
  "College of Sports, Physical Education and Recreation": [
    "Professional Studies Department",
  ],
  "Division of Engineering Technology": [
    "Metal Department",
    "Wood Department",
  ],
  "King Faisal Center for Islamic, Arabic and Asian Studies": [
    "International Relations Department",
    "Islamic Banking and Finance Department",
    "Islamic Studies Department",
    "Teaching Arabic Department",
  ],
};

const clean = (v) => String(v ?? '').trim();

/* What is wrong with a college and department pair, or '' when it is fine.
   needDepartment: the department must be filled in too (researcher, Chairperson).
   An empty department is allowed when it isn't needed; a filled-in one must be
   one of that college's departments.                                            */
const placeProblem = (college, department, { needDepartment = false } = {}) => {
  const c = clean(college);
  const d = clean(department);
  if (!c) return 'Please choose your college.';
  if (!COLLEGE_DEPARTMENTS[c]) return 'Please choose a college from the list.';
  if (!d) return needDepartment ? 'Please choose your department.' : '';
  if (!COLLEGE_DEPARTMENTS[c].includes(d)) return 'Please choose a department of that college from the list.';
  return '';
};

/* A researcher can only submit once their college and department are set:
   they decide which college offices endorse the submission.                      */
const PLACE_MISSING = {
  message: 'Please set your college and department in your Profile before submitting. If you can\'t change them there, contact the Administrator.',
  code: 'PLACE_MISSING',
};
const researcherPlaceMissing = (user) => !!placeProblem(user?.college, user?.department, { needDepartment: true });

module.exports = { COLLEGE_DEPARTMENTS, placeProblem, researcherPlaceMissing, PLACE_MISSING };