import test from 'node:test';
import assert from 'node:assert/strict';

function computeAdjustmentVisibility(adjustments, { canApproveAdj }) {
  const list = [];
  for (const a of adjustments) {
    const st = String(a.status || '').toUpperCase();
    const isPending = (st === 'PENDING' || st === 'STEP1_APPROVED' || st === 'CHỜ DUYỆT') && canApproveAdj;
    const isDone = (st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI') && canApproveAdj;
    if (!isPending && !isDone) continue;
    list.push({ id: `adj-${a.id}`, isPending, status: st });
  }
  return list;
}

function computeLeaveVisibility(leaves, { userId, isHighest, canApproveLeave1, canApproveLeave2 }) {
  const list = [];
  for (const l of leaves) {
    const st = String(l.status || '').toUpperCase();
    const isStep1Pending = (st === 'PENDING' || st === 'CHỜ DUYỆT') && (canApproveLeave1 || l.step1ReviewerId === userId);
    const isStep2Pending = (st === 'STEP1_APPROVED' || st === 'CHỜ BAN GĐ') && (canApproveLeave2 || l.step2ReviewerId === userId);
    const isPending = isStep1Pending || isStep2Pending;
    const isLeaveRelated = isHighest || canApproveLeave1 || canApproveLeave2 || l.step1ReviewerId === userId || l.step2ReviewerId === userId || l.userId === userId;
    const isDone = (st === 'APPROVED' || st === 'REJECTED' || st === 'ĐÃ DUYỆT' || st === 'TỪ CHỐI') && isLeaveRelated;
    if (!isPending && !isDone) continue;
    list.push({ id: `leave-${l.id}`, isPending });
  }
  return list;
}

function computePurchaseStatusLabel(pr, { userId, isHighest }) {
  const isCheckPending = pr.status === 'PENDING_CHECK' && (pr.checkerId === userId || isHighest);
  const isReviewPending = pr.status === 'CHECKED_WAITING_APPROVAL' && (pr.reviewerId === userId || isHighest);
  const hasUnfinishedItems =
    pr.status !== 'RECEIVED' &&
    pr.status !== 'REJECTED' &&
    (pr.items || []).some((it) => !['Đã có hàng', 'Từ chối'].includes(it.currentStatus || ''));

  return isCheckPending || (hasUnfinishedItems && (pr.items || []).some((it) => !it.currentStatus || it.currentStatus === 'Chờ kiểm tra'))
    ? 'Chờ kiểm tra'
    : isReviewPending || (hasUnfinishedItems && (pr.items || []).some((it) => it.currentStatus === 'Chờ lãnh đạo duyệt'))
    ? 'Chờ lãnh đạo duyệt'
    : pr.status === 'REJECTED'
    ? 'Từ chối'
    : 'Đã duyệt';
}

function computeAssetRequestVisibility(assetReqs, { userId, isHighest }) {
  const list = [];
  for (const req of assetReqs) {
    const isCheckPending = (req.status === 'PENDING_CHECK' || req.status === 'PENDING') && (req.checkerId === userId || isHighest);
    const isApprovePending = req.status === 'CHECKED_WAITING_APPROVAL' && (req.approverId === userId || isHighest);
    const isPending = isCheckPending || isApprovePending;
    const isRelated = isHighest || req.checkerId === userId || req.approverId === userId || req.creatorId === userId;
    const isDone = (req.status === 'APPROVED' || req.status === 'REJECTED') && isRelated;
    if (!isPending && !isDone) continue;
    list.push({ id: `asset-${req.id}`, isPending });
  }
  return list;
}

function filterTransactionsByKind(txs, txKindFilter) {
  return txs.filter((tx) => {
    if (txKindFilter === 'ALL') return true;
    const isCcdc = tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED' || (tx.notes || '').includes('[ASSET_INFO:') || (tx.notes || '').includes('[CCDC]');
    if (txKindFilter === 'CCDC') return tx.type === 'IMPORT' && isCcdc;
    return !isCcdc;
  });
}

function resolveAssetInfo(tx, engineers) {
  const cleanNote = (tx.notes || '').replace(/\[ASSET_INFO:[\s\S]*?\]/g, '').trim();
  let resolvedReceiver = tx.receiverName;
  if (!resolvedReceiver && tx.notes) {
    const m = tx.notes.match(/\[ASSET_INFO:(\{[\s\S]*?\})\]/);
    if (m) {
      try {
        const info = JSON.parse(m[1]);
        const eng = engineers.find((e) => e.id === info.receiverId);
        if (eng) resolvedReceiver = eng.name || eng.fullName;
      } catch {}
    }
  }
  return { cleanNote, resolvedReceiver: resolvedReceiver || 'Chưa chỉ định' };
}

test('Bù công: nhân viên thường không thấy đơn đã duyệt hoặc chờ duyệt', () => {
  const adjs = [
    { id: '1', status: 'PENDING' },
    { id: '2', status: 'APPROVED' },
    { id: '3', status: 'REJECTED' },
  ];
  assert.deepEqual(computeAdjustmentVisibility(adjs, { canApproveAdj: false }), []);
});

test('Bù công: người có quyền hoặc cấp cao nhất thấy cả chờ duyệt và đã xử lý', () => {
  const adjs = [
    { id: '1', status: 'PENDING' },
    { id: '2', status: 'APPROVED' },
  ];
  const res = computeAdjustmentVisibility(adjs, { canApproveAdj: true });
  assert.equal(res.length, 2);
});

test('Nghỉ phép: chỉ người liên quan mới thấy đơn đã xử lý', () => {
  const leaves = [{ id: 'l1', status: 'APPROVED', userId: 'u1', step1ReviewerId: 'u2', step2ReviewerId: 'u3' }];
  assert.equal(computeLeaveVisibility(leaves, { userId: 'u99', isHighest: false, canApproveLeave1: false, canApproveLeave2: false }).length, 0);
  assert.equal(computeLeaveVisibility(leaves, { userId: 'u1', isHighest: false, canApproveLeave1: false, canApproveLeave2: false }).length, 1);
  assert.equal(computeLeaveVisibility(leaves, { userId: 'u99', isHighest: true, canApproveLeave1: false, canApproveLeave2: false }).length, 1);
});

test('Mua hàng: statusLabel hiển thị đúng trạng thái thực tế của vật tư bên trong', () => {
  const prCheck = { status: 'APPROVED', checkerId: 'u1', reviewerId: 'u2', items: [{ currentStatus: 'Chờ kiểm tra' }] };
  assert.equal(computePurchaseStatusLabel(prCheck, { userId: 'u1', isHighest: false }), 'Chờ kiểm tra');

  const prReview = { status: 'APPROVED', checkerId: 'u1', reviewerId: 'u2', items: [{ currentStatus: 'Chờ lãnh đạo duyệt' }] };
  assert.equal(computePurchaseStatusLabel(prReview, { userId: 'u2', isHighest: false }), 'Chờ lãnh đạo duyệt');

  const prDone = { status: 'APPROVED', checkerId: 'u1', reviewerId: 'u2', items: [{ currentStatus: 'Đã có hàng' }] };
  assert.equal(computePurchaseStatusLabel(prDone, { userId: 'u2', isHighest: true }), 'Đã duyệt');
});

test('Cấp phát tài sản trong Trung tâm phê duyệt: chỉ người liên quan mới thấy', () => {
  const reqs = [{ id: 'a1', status: 'PENDING_CHECK', checkerId: 'u2', approverId: 'u3', creatorId: 'u1' }];
  assert.equal(computeAssetRequestVisibility(reqs, { userId: 'u99', isHighest: false }).length, 0);
  assert.equal(computeAssetRequestVisibility(reqs, { userId: 'u2', isHighest: false })[0].isPending, true);
  assert.equal(computeAssetRequestVisibility(reqs, { userId: 'u99', isHighest: true })[0].isPending, true);
});

test('Nhập / Xuất kho: tab Công cụ dụng cụ chỉ hiển thị giao dịch IMPORT CCDC, không hiển thị EXPORT', () => {
  const txs = [
    { id: '1', type: 'IMPORT', isAsset: true },
    { id: '2', type: 'EXPORT', isAsset: true },
    { id: '3', type: 'IMPORT', isAsset: false },
  ];
  const ccdcOnly = filterTransactionsByKind(txs, 'CCDC');
  assert.deepEqual(ccdcOnly.map((x) => x.id), ['1']);
  const matOnly = filterTransactionsByKind(txs, 'MATERIAL');
  assert.deepEqual(matOnly.map((x) => x.id), ['3']);
});

test('Cấp phát tài sản: tách ASSET_INFO khỏi ghi chú và tự tra cứu tên nhân sự', () => {
  const tx = {
    notes: 'Giao máy khoan [ASSET_INFO:{"receiverId":"e1","isAsset":true}]',
    receiverName: '',
  };
  const { cleanNote, resolvedReceiver } = resolveAssetInfo(tx, [{ id: 'e1', name: 'demo' }]);
  assert.equal(cleanNote, 'Giao máy khoan');
  assert.equal(resolvedReceiver, 'demo');
});

function canExportQuantity(currentStock, exportQty) {
  const avail = Number(currentStock ?? 0);
  if (avail <= 0 || Number(exportQty) > avail) return false;
  return true;
}

function filterProjectAssets(txs, projectId, projects) {
  return txs.filter((tx) => {
    if (tx.type !== 'EXPORT' || !(tx.isAsset || tx.custodyStatus === 'IN_USE' || tx.custodyStatus === 'RETURNED')) return false;
    if (projectId) {
      const curProj = projects.find((p) => p.id === projectId || p.code === projectId);
      const pCode = curProj?.code || projectId;
      const pName = curProj?.name || '';
      const matchSource = tx.sourceOrProject === pCode || (pName && tx.sourceOrProject === pName);
      if (!matchSource) return false;
    }
    return true;
  });
}

test('Chặn xuất kho khi tồn kho <= 0 hoặc xuất vượt quá tồn kho', () => {
  assert.equal(canExportQuantity(0, 1), false);
  assert.equal(canExportQuantity(-2, 1), false);
  assert.equal(canExportQuantity(3, 4), false);
  assert.equal(canExportQuantity(3, 3), true);
  assert.equal(canExportQuantity(5, 2), true);
});

test('Kho Dự án > Cấp phát tài sản: chỉ hiển thị tài sản thuộc đúng dự án đang mở', () => {
  const projects = [{ id: 'p1', code: 'TBA-TL', name: 'Trạm biến áp 110kV KCN Thanh Lộc' }];
  const txs = [
    { id: '1', type: 'EXPORT', isAsset: true, sourceOrProject: 'Trạm biến áp 110kV KCN Thanh Lộc' },
    { id: '2', type: 'EXPORT', isAsset: true, sourceOrProject: 'dsa' },
  ];
  const res = filterProjectAssets(txs, 'p1', projects);
  assert.deepEqual(res.map((x) => x.id), ['1']);
});

function computeFundVisibility(fr, { userId, isHighest }) {
  const st = String(fr.status || '');
  const isFundRelated = fr.checkerId === userId || fr.approverId === userId || fr.accountantId === userId || fr.creatorId === userId || isHighest;
  const isFinalFund = st === 'COMPLETED' || st === 'REJECTED' || st === 'REJECTED_BY_CHECKER';
  const isPending = !isFinalFund && isFundRelated;
  const isDone = isFinalFund && isFundRelated;
  return { isPending, isDone };
}

test('Cấp quỹ: giữ ở tab đầu khi đang chạy quy trình, chuyển sang Đã xử lý khi kết thúc', () => {
  const frInProgress = { status: 'CHECKED_WAITING_APPROVAL', creatorId: 'u1', checkerId: 'u2', approverId: 'u3', accountantId: 'u4' };
  assert.deepEqual(computeFundVisibility(frInProgress, { userId: 'u2', isHighest: false }), { isPending: true, isDone: false });
  assert.deepEqual(computeFundVisibility(frInProgress, { userId: 'u99', isHighest: false }), { isPending: false, isDone: false });

  const frDone = { status: 'COMPLETED', creatorId: 'u1', checkerId: 'u2', approverId: 'u3', accountantId: 'u4' };
  assert.deepEqual(computeFundVisibility(frDone, { userId: 'u2', isHighest: false }), { isPending: false, isDone: true });
});
