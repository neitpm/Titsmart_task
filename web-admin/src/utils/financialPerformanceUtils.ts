/**
 * Project Financial Performance & Profitability Calculator
 * 
 * Chuẩn mực tài chính thi công công trình:
 * 1. Tách biệt Lợi nhuận kế hoạch vs Lợi nhuận thực tế tạm tính.
 * 2. Tách biệt Lợi nhuận kinh tế (P&L) vs Dòng tiền thực tế (Cash Flow).
 * 3. Phân định rõ 2 chiều:
 *    - Đầu ra: Hợp đồng CĐT, Phụ lục tăng/giảm DT, Doanh thu nghiệm thu, Doanh thu đã thu.
 *    - Đầu vào: Mua sắm/Thầu phụ, Phụ lục đầu vào, Nhân công (Công nhật + Khoán), Chi phí hiện trường, Khấu hao/Dự phòng.
 */

import { Project, ProjectPurchasing, ProjectExpense, LaborPayroll, DocumentTrack, ProjectMaterialPlan } from '../types';

export interface ProjectFinancialMetrics {
  // === 1. DOANH THU & ĐẦU RA (REVENUE) ===
  contractOutputBase: number; // Giá trị hợp đồng đầu ra gốc đã ký với CĐT/Khách hàng
  appendicesOutputAmount: number; // Phụ lục đầu ra tăng/giảm (+/-) sau VAT
  appendicesOutputPreTax: number; // Phụ lục đầu ra trước VAT
  appendicesOutputVat: number; // Tiền VAT của phụ lục đầu ra
  totalApprovedRevenue: number; // Tổng doanh thu hợp đồng điều chỉnh = Gốc + Phụ lục (dự toán)
  estimatedRevenue: number; // Doanh thu dự toán (Hợp đồng gốc + Phụ lục đầu ra)
  actualRevenue: number; // Doanh thu thực tế (theo chốt HĐ / nghiệm thu / đã thu)
  acceptedRevenue: number; // Doanh thu đã nghiệm thu giai đoạn / đủ điều kiện ghi nhận
  unacceptedRevenue: number; // Khối lượng đang thi công chưa nghiệm thu (WIP) = Tổng DT điều chỉnh - Đã nghiệm thu
  retentionMoneyAmount: number; // Tạm giữ bảo hành (thường 5% của Đã nghiệm thu hoặc Hợp đồng)
  revenueCollected: number; // Doanh thu thực tế CĐT đã thanh toán
  revenueReceivable: number; // Còn phải thu từ CĐT = Đã nghiệm thu - Đã thu

  // === 2. GIÁ VỐN KẾ HOẠCH (BUDGETED COST) ===
  plannedPurchasingCost: number; // Kế hoạch mua hàng / thầu phụ đã duyệt (Vật tư + Thầu phụ)
  plannedLaborCost: number; // Ngân sách dự toán nhân công
  plannedExpenseCost: number; // Ngân sách dự toán chi phí hiện trường
  plannedContingencyCost: number; // Chi phí dự phòng rủi ro biến động giá / phát sinh (3-5%)
  totalPlannedCost: number; // Tổng giá vốn kế hoạch = Mua sắm + Nhân công + Chi phí + Dự phòng

  // === 3. GIÁ VỐN THỰC TẾ PHÁT SINH (ACTUAL COST / COGS) ===
  actualPurchasingCommitted: number; // Giá trị đơn mua hàng/thầu phụ đã ký kết (+ phụ lục đầu vào)
  actualPurchasingPaid: number; // Tiền vật tư/thầu phụ đã thanh toán
  actualPurchasingPayable: number; // Công nợ còn phải trả nhà cung cấp/thầu phụ
  actualLaborCost: number; // Chi phí nhân công công nhật / khoán thực tế phát sinh
  actualExpenseCost: number; // Chi phí hiện trường thực tế đã chi/đã duyệt
  actualInputDocCost?: number; // Giá trị hồ sơ đầu vào độc lập chưa qua mua hàng/sổ chi phí
  allocatedGeneralCost: number; // Chi phí chung / khấu hao máy móc CCDC phân bổ (nếu có)
  totalActualCost: number; // Tổng giá vốn thực tế phát sinh = Mua hàng cam kết + Nhân công + Chi phí + Phân bổ

  // === 4. LỢI NHUẬN DỰ ÁN (PROFITABILITY) ===
  plannedGrossProfit: number; // Lợi nhuận kế hoạch = Tổng DT phê duyệt - Tổng giá vốn kế hoạch
  plannedGrossMarginPercent: number; // Biên lợi nhuận kế hoạch % = (LN kế hoạch / Tổng DT phê duyệt) * 100

  actualEstimatedProfit: number; // Lợi nhuận thực tế tạm tính = Doanh thu đã nghiệm thu - Tổng giá vốn thực tế
  actualGrossMarginPercent: number; // Biên lợi nhuận thực tế % = (LN tạm tính / Doanh thu đã nghiệm thu) * 100

  costVariance: number; // Chênh lệch giá vốn = Kế hoạch - Thực tế (Dương: Tiết kiệm chi phí, Âm: Vượt ngân sách)
  costHealthStatus: 'HEALTHY' | 'WARNING' | 'DANGER'; // Đánh giá mức độ an toàn tài chính

  // === 5. DÒNG TIỀN DỰ ÁN (CASH FLOW - TÁCH BIỆT HOÀN TOÀN VỚI LỢI NHUẬN) ===
  cashInflow: number; // Tổng tiền đã thu vào từ dự án
  cashOutflow: number; // Tổng tiền thực tế đã chi ra (Vật tư đã trả + Nhân công + Chi phí)
  netCashFlow: number; // Dòng tiền ròng hiện tại = Tiền vào - Tiền ra
  workingCapitalStatus: 'SURPLUS' | 'DEFICIT'; // Thặng dư tiền hay đang phải bù vốn lưu động
}

export const calculateProjectFinancialPerformance = (
  project: Project | null | undefined,
  purchasingPlans: ProjectPurchasing[],
  expenses: ProjectExpense[],
  laborPayrolls: LaborPayroll[],
  documentTracks: DocumentTrack[],
  materialPlans: ProjectMaterialPlan[] = []
): ProjectFinancialMetrics => {
  const code = project?.code || '';

  // 1. Lọc dữ liệu theo dự án
  const projPurchasing = purchasingPlans.filter(p => p.projectCode === code);
  const projExpenses = expenses.filter(p => p.projectCode === code);
  const projLabor = laborPayrolls.filter(p => p.projectCode === code);
  const projDocs = documentTracks.filter(d => d.projectCode === code || (project?.id && d.projectId === project.id));

  // Tách hồ sơ đầu ra và đầu vào
  const outputDocs = projDocs.filter(d => d.flowType === 'output');
  const inputDocs = projDocs.filter(d => d.flowType === 'input');

  // --- 1. DOANH THU & ĐẦU RA ---
  // Tìm tất cả hợp đồng đầu ra (không phải phụ lục và không phải nghiệm thu) có giá trị > 0
  const outputContracts = outputDocs.filter(
    (d) =>
      !d.contractName?.toLowerCase().includes('phụ lục') &&
      !d.subType?.toLowerCase().includes('phụ lục') &&
      !d.contractName?.toLowerCase().includes('nghiệm thu') &&
      !d.subType?.toLowerCase().includes('nghiệm thu') &&
      Number(d.contractValue || d.totalAmount || 0) > 0
  );

  const projContractVal = Number(project?.contractValue || 0);
  const docContractVal = outputContracts.reduce(
    (sum, d) => sum + Number(d.contractValue || d.totalAmount || 0),
    0
  );
  const contractOutputBase = projContractVal > 0 ? projContractVal : docContractVal;

  // Phụ lục đầu ra (tăng/giảm giá trị hợp đồng với CĐT)
  const outputAppendices = outputDocs.filter(d => 
    d.contractName?.toLowerCase().includes('phụ lục') || 
    d.subType?.toLowerCase().includes('phụ lục')
  );
  const appendicesOutputAmount = outputAppendices.reduce((sum, d) => sum + Number(d.totalAmount ?? d.contractValue ?? 0), 0);
  const appendicesOutputPreTax = outputAppendices.reduce((sum, d) => {
    const val = Number(d.totalAmount ?? d.contractValue ?? 0);
    const preTax = d.beforeTaxAmount ?? Math.round(val / (1 + (d.vatRate ?? 10) / 100));
    return sum + preTax;
  }, 0);
  const appendicesOutputVat = Math.max(0, appendicesOutputAmount - appendicesOutputPreTax);

  // Doanh thu đã nghiệm thu: Tính từ các hồ sơ nghiệm thu đầu ra hoặc trường acceptedAmount
  const acceptedRevenueFromDocs = outputDocs.reduce((sum, d) => {
    if (d.acceptedAmount && d.acceptedAmount > 0) return sum + Number(d.acceptedAmount);
    if (d.subType?.toLowerCase().includes('nghiệm thu') || d.contractName?.toLowerCase().includes('nghiệm thu')) {
      return sum + Number(d.totalAmount ?? d.contractValue ?? 0);
    }
    return sum;
  }, 0);

  // Tiền CĐT đã chuyển vào Quỹ thu (loại trừ dòng chuyển quỹ nội bộ)
  const incomeFromExpenses = projExpenses
    .filter((e) => {
      const c = (e.content || '').trim().toLowerCase();
      const d = (e.description || '').toLowerCase();
      return !c.includes('chuyển quỹ') && !d.includes('chuyển quỹ');
    })
    .reduce((sum, e) => sum + Number(e.incomeAmount || 0), 0);

  const contractAndAppendices = contractOutputBase + appendicesOutputAmount;
  const estimatedRevenue =
    contractAndAppendices > 0
      ? contractAndAppendices
      : acceptedRevenueFromDocs > 0
      ? acceptedRevenueFromDocs
      : incomeFromExpenses;
  const totalApprovedRevenue = estimatedRevenue;

  const actualRevenueFromDocs = outputDocs.reduce((sum, d) => {
    if (d.isSettled) {
      return sum + Number(d.actualRevenue ?? d.paidAmount ?? d.prepayAmount ?? 0);
    }
    if (d.actualRevenue != null) {
      return sum + Number(d.actualRevenue);
    }
    if (d.acceptedAmount && d.acceptedAmount > 0) {
      return sum + Number(d.acceptedAmount);
    }
    return sum + Number(d.paidAmount ?? d.prepayAmount ?? 0);
  }, 0);
  const actualRevenue = actualRevenueFromDocs > 0 ? actualRevenueFromDocs : incomeFromExpenses;

  // Nếu chưa có hồ sơ nghiệm thu riêng, ước tính theo % tiến độ dự án
  const acceptedRevenue = acceptedRevenueFromDocs > 0
    ? acceptedRevenueFromDocs
    : Math.round(totalApprovedRevenue * (Math.min(100, Math.max(0, project?.progressPercent || 0)) / 100));

  const unacceptedRevenue = Math.max(0, totalApprovedRevenue - acceptedRevenue);

  // Tạm giữ bảo hành (ước tính 5% của doanh thu đã nghiệm thu)
  const retentionMoneyAmount = Math.round(acceptedRevenue * 0.05);

  // Tiền CĐT đã thanh toán thực tế (tổng hợp từ outputDocs và quỹ thu thực tế)
  const revenueCollectedFromDocs = outputDocs.reduce((sum, d) => sum + Number(d.paidAmount ?? d.prepayAmount ?? 0), 0);
  const revenueCollected = Math.max(revenueCollectedFromDocs, incomeFromExpenses);
  const revenueReceivable =
    outputDocs.length > 0
      ? outputDocs.reduce((sum, d) => {
          if (d.isSettled) return sum;
          const val = Number(d.acceptedAmount || d.totalAmount || d.contractValue || 0);
          const paid = Number(d.paidAmount ?? d.prepayAmount ?? 0);
          return sum + Math.max(0, val - paid);
        }, 0)
      : Math.max(0, acceptedRevenue - revenueCollected);

  // --- 2. GIÁ VỐN KẾ HOẠCH (DỰ TOÁN / BUDGET) ---
  // Dự toán mua sắm: Tổng giá trị vật tư dự toán ban đầu hoặc tổng hợp đồng mua sắm kế hoạch
  const plannedPurchasingCost = projPurchasing.reduce((sum, p) => sum + Number(p.totalAmount ?? 0), 0);
  
  // Lọc sạch chi phí thực chi từ Sổ chi phí (loại dòng Quỹ, Chuyển quỹ, Từ chối/Hủy)
  const validOutflowExpenses = projExpenses.filter((e: any) => {
    const c = (e.content || '').trim().toLowerCase();
    const d = (e.description || '').toLowerCase();
    const st = String(e.status || '').trim().toLowerCase();
    if (c === 'quỹ') return false;
    if (c.includes('chuyển quỹ') || d.includes('chuyển quỹ')) return false;
    if (['từ chối', 'đã hủy', 'rejected', 'cancelled'].includes(st)) return false;
    return Number(e.totalAmount || 0) > 0;
  });

  // Dự toán nhân công & chi phí
  const plannedLaborCost = projLabor.reduce((sum, l) => sum + Number(l.totalAmount ?? 0), 0);
  const actualExpenseCost = validOutflowExpenses.reduce((sum, e) => sum + Number(e.totalAmount || 0), 0);
  const plannedExpenseCost = actualExpenseCost;
  
  // Chi phí dự phòng 5% trên tổng dự toán mua sắm & chi phí
  const plannedContingencyCost = Math.round((plannedPurchasingCost + plannedExpenseCost + plannedLaborCost) * 0.05);
  const totalPlannedCost = plannedPurchasingCost + plannedLaborCost + plannedExpenseCost + plannedContingencyCost;

  // --- 3. GIÁ VỐN THỰC TẾ PHÁT SINH ---
  // Mua hàng thực tế: Cam kết theo đơn đặt hàng / hợp đồng mua sắm
  const actualPurchasingCommitted = projPurchasing.reduce((sum, p) => sum + Number(p.totalAmount ?? 0), 0);
  const actualPurchasingPaid = projPurchasing.reduce(
    (sum, p) => sum + Number((p as any).costPaidAmount ?? p.prepayAmount ?? 0),
    0
  );
  const actualPurchasingPayable = Math.max(0, actualPurchasingCommitted - actualPurchasingPaid);

  // Nhân công thực tế
  const actualLaborCost = projLabor.reduce((sum, l) => sum + Number(l.totalAmount ?? 0), 0);

  // Chống tính trùng giữa Mua hàng và Sổ chi phí
  const purchasingInExpenses = validOutflowExpenses
    .filter((e: any) =>
      Boolean(
        e.purchasingId ||
        e.purchaseRequestId ||
        String(e.category || '').toLowerCase().includes('vật tư')
      )
    )
    .reduce((sum, e) => sum + Number(e.totalAmount || 0), 0);

  const purchasingRecorded = Math.max(actualPurchasingPaid, purchasingInExpenses);
  const unpaidPurchasingCommitted = Math.max(0, actualPurchasingCommitted - purchasingRecorded);

  // Bổ sung giá trị từ Hồ sơ đầu vào độc lập chưa qua Mua hàng / Sổ chi phí
  const linkedExpenseDocIds = new Set(
    validOutflowExpenses
      .map((e: any) => e.documentId || e.documentTrackId)
      .filter(Boolean)
  );
  const standaloneInputDocs = inputDocs.filter(
    (d: any) =>
      !d.purchasingId &&
      !d.purchaseRequestId &&
      !linkedExpenseDocIds.has(d.id)
  );
  const actualInputDocCost = standaloneInputDocs.reduce((sum, d) => {
    const val = Number(d.totalAmount ?? d.contractValue ?? d.paidAmount ?? 0);
    return sum + (val > 0 ? val : 0);
  }, 0);

  // Phân bổ chi phí máy móc & CCDC (hiện tại tính 0 hoặc từ ghi chú tài sản)
  const allocatedGeneralCost = 0;

  const totalActualCost =
    actualExpenseCost +
    actualLaborCost +
    unpaidPurchasingCommitted +
    actualInputDocCost +
    allocatedGeneralCost;

  // --- 4. LỢI NHUẬN DỰ ÁN ---
  const plannedGrossProfit = totalApprovedRevenue - totalPlannedCost;
  const plannedGrossMarginPercent = totalApprovedRevenue > 0
    ? Math.round((plannedGrossProfit / totalApprovedRevenue) * 1000) / 10
    : 0;

  // Lợi nhuận thực tế tạm tính đồng bộ theo Doanh thu thực tế - Tổng giá vốn thực tế
  const profitRevenueBase = actualRevenue > 0 ? actualRevenue : totalApprovedRevenue;
  const actualEstimatedProfit = actualRevenue - totalActualCost;
  const actualGrossMarginPercent = profitRevenueBase > 0
    ? Math.round((actualEstimatedProfit / profitRevenueBase) * 1000) / 10
    : 0;

  const costVariance = totalPlannedCost - totalActualCost;

  let costHealthStatus: 'HEALTHY' | 'WARNING' | 'DANGER' = 'HEALTHY';
  if (profitRevenueBase > 0) {
    if (totalActualCost > profitRevenueBase || actualEstimatedProfit < 0) {
      costHealthStatus = 'DANGER';
    } else if (actualGrossMarginPercent < 10 || totalActualCost > totalPlannedCost * 0.95) {
      costHealthStatus = 'WARNING';
    }
  }

  // --- 5. DÒNG TIỀN DỰ ÁN (CASH FLOW) ---
  const cashInflow = revenueCollected;
  const cashOutflow = actualPurchasingPaid + actualLaborCost + actualExpenseCost;
  const netCashFlow = cashInflow - cashOutflow;
  const workingCapitalStatus: 'SURPLUS' | 'DEFICIT' = netCashFlow >= 0 ? 'SURPLUS' : 'DEFICIT';

  return {
    contractOutputBase,
    appendicesOutputAmount,
    appendicesOutputPreTax,
    appendicesOutputVat,
    totalApprovedRevenue,
    estimatedRevenue,
    actualRevenue,
    acceptedRevenue,
    unacceptedRevenue,
    retentionMoneyAmount,
    revenueCollected,
    revenueReceivable,

    plannedPurchasingCost,
    plannedLaborCost,
    plannedExpenseCost,
    plannedContingencyCost,
    totalPlannedCost,

    actualPurchasingCommitted,
    actualPurchasingPaid,
    actualPurchasingPayable,
    actualLaborCost,
    actualExpenseCost,
    actualInputDocCost,
    allocatedGeneralCost,
    totalActualCost,

    plannedGrossProfit,
    plannedGrossMarginPercent,
    actualEstimatedProfit,
    actualGrossMarginPercent,
    costVariance,
    costHealthStatus,

    cashInflow,
    cashOutflow,
    netCashFlow,
    workingCapitalStatus,
  };
};

export const formatMoney = (val?: number | null): string => {
  return new Intl.NumberFormat('vi-VN').format(Math.round(val || 0));
};
