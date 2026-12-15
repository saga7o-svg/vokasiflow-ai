/**
 * Public API surface for client routes & server functions.
 *
 * Domain implementations live under `src/server/api/*` so teams can read,
 * modify, and test each module independently while preserving every existing
 * import path across the codebase.
 */

export {
  cleanCompanyKey,
  findMatchingCompanyId,
  isDemoEmail,
  isSuperAdminEmail,
  normalizeInternshipStatus,
} from "@/server/api/shared";

export {
  getMe,
  listPublicSchools,
  registerTeacherAccount,
  updateTeacherProfileFn,
} from "@/server/api/auth-profile";

export { getDashboard, globalSearch } from "@/server/api/dashboard";

export {
  bulkDeleteSchools,
  bulkUpdateSchoolsStatus,
  deleteSchool,
  importSchoolsBulk,
  listSchools,
  saveSchool,
} from "@/server/api/schools";

export {
  bulkDeleteStudents,
  bulkUpdateStudentsStatus,
  clearAllStudents,
  deleteStudent,
  importStudentsBulk,
  listStudents,
  saveStudent,
} from "@/server/api/students";

export {
  bulkDeleteCompanies,
  bulkUpdateCompaniesStatus,
  clearAllCompanies,
  deleteCompany,
  deleteCompanyBranch,
  importCompanyBranchesBulk,
  listCompanies,
  saveCompany,
  saveCompanyBranch,
  saveQuota,
  seedDefaultCompaniesAndBranches,
} from "@/server/api/companies";

export {
  bulkDeleteInternships,
  bulkUpdateInternshipsStatus,
  decideInternship,
  deleteInternshipParticipant,
  getInternship,
  importInternshipsBulk,
  listInternships,
  listPendingInternships,
  saveAttendance,
  saveEvaluation,
  saveInternshipParticipant,
  saveReport,
  submitInternship,
  updateInternshipStatus,
} from "@/server/api/internships";

export { getForecast, getSchoolPerformance } from "@/server/api/analytics";

export { createGuruUser, deleteUser, listUsers, updateUser } from "@/server/api/users";

export {
  analyzeCurriculumFn,
  getGoogleRoutePolylineFn,
  getNearestSchoolsRecommendationFn,
  getSpecialSkillsStudentMatchingFn,
} from "@/server/api/ai-maps";
