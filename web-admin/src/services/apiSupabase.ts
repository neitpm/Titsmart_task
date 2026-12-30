import { documentTracksApi, activityLogsApi, notificationsApi, directMessagesApi, brandingApi } from './api/documentApi';
import { accountingFinanceApi, fundRequestsApi, paymentRequestsApi, purchaseRequestsApi } from './api/financeApi';
import { engineersApi, attendanceApi, leavesApi, adjustmentsApi, payrollApi, customRoleLevelsApi } from './api/hrPayrollApi';
import { materialsApi } from './api/inventoryApi';
import { projectsApi, tasksApi, fieldLogsApi, issuesApi } from './api/projectTaskApi';

export { ensureAuthSession, getCurrentCompanyId, handleSessionExpired } from './api/sharedHelpers';

export {
  projectsApi,
  tasksApi,
  fieldLogsApi,
  issuesApi,
  accountingFinanceApi,
  fundRequestsApi,
  paymentRequestsApi,
  purchaseRequestsApi,
  materialsApi,
  engineersApi,
  attendanceApi,
  leavesApi,
  adjustmentsApi,
  payrollApi,
  customRoleLevelsApi,
  documentTracksApi,
  activityLogsApi,
  notificationsApi,
  directMessagesApi,
  brandingApi,
};

export const api = {
  projects: projectsApi,
  tasks: tasksApi,
  materials: materialsApi,
  issues: issuesApi,
  engineers: engineersApi,
  activityLogs: activityLogsApi,
  accounting: {
    ...accountingFinanceApi,
    ...documentTracksApi,
  },
  fieldLogs: fieldLogsApi,
  notifications: notificationsApi,
  attendance: attendanceApi,
  leaves: leavesApi,
  adjustments: adjustmentsApi,
  payroll: payrollApi,
  fundRequests: fundRequestsApi,
  paymentRequests: paymentRequestsApi,
  purchaseRequests: purchaseRequestsApi,
  directMessages: directMessagesApi,
  customRoleLevels: customRoleLevelsApi,
  branding: brandingApi,
};
