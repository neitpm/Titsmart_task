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
  assert.equal(res[0].isPending, true);
  assert.equal(res[1].isPending, false);
});

test('Mua hàng: statusLabel hiển thị đúng trạng thái thực tế của vật tư bên trong', () => {
  const prCheck = {
    status: 'APPROVED',
    checkerId: 'u1',
    reviewerId: 'u2',
    items: [{ currentStatus: 'Chờ kiểm tra' }],
  };
  assert.equal(computePurchaseStatusLabel(prCheck, { userId: 'u1', isHighest: false }), 'Chờ kiểm tra');

  const prReview = {
    status: 'APPROVED',
    checkerId: 'u1',
    reviewerId: 'u2',
    items: [{ currentStatus: 'Chờ lãnh đạo duyệt' }],
  };
  assert.equal(computePurchaseStatusLabel(prReview, { userId: 'u2', isHighest: false }), 'Chờ lãnh đạo duyệt');

  const prDone = {
    status: 'APPROVED',
    checkerId: 'u1',
    reviewerId: 'u2',
    items: [{ currentStatus: 'Đã có hàng' }],
  };
  assert.equal(computePurchaseStatusLabel(prDone, { userId: 'u2', isHighest: true }), 'Đã duyệt');
});
