-- Integration Test Suite for Purchase Request RPCs & Atomic Warehouse Transactions
-- Chạy trong Supabase SQL Editor hoặc psql sau khi apply migration 20261217_purchase_requests_workflow.sql

BEGIN;

DO $$
DECLARE
  v_creator_uid UUID := gen_random_uuid();
  v_checker_uid UUID := gen_random_uuid();
  v_reviewer_uid UUID := gen_random_uuid();
  v_other_uid UUID := gen_random_uuid();
  v_req_id UUID;
  v_item_id UUID;
  v_res JSONB;
  v_err TEXT;
  v_receipt_count INTEGER;
  v_tx_count INTEGER;
BEGIN
  -- 0. Seed test engineers
  INSERT INTO public.engineers (id, name, username, role, permissions)
  VALUES
    (v_creator_uid, 'Test Creator', 'test_creator', 'Nhân viên', ARRAY['CREATE_PURCHASE_REQUEST']),
    (v_checker_uid, 'Test Checker', 'test_checker', 'Kỹ thuật', ARRAY[]::TEXT[]),
    (v_reviewer_uid, 'Test Reviewer', 'test_reviewer', 'Quản lý', ARRAY['APPROVE_PURCHASE_ORDER']),
    (v_other_uid, 'Test Warehouse', 'test_wh', 'Thủ kho', ARRAY['MANAGE_INVENTORY'])
  ON CONFLICT DO NOTHING;

  -- Create sample purchase request
  INSERT INTO public.purchase_requests (
    code, project_code, project_name, creator_id, creator_name, checker_id, checker_name, reviewer_id, reviewer_name, status, version
  ) VALUES (
    'YCMH-TEST-001', 'PRJ-TEST', 'Dự án Test', v_creator_uid::TEXT, 'Test Creator', v_checker_uid::TEXT, 'Test Checker', v_reviewer_uid::TEXT, 'Test Reviewer', 'PENDING_CHECK', 1
  ) RETURNING id INTO v_req_id;

  INSERT INTO public.purchase_request_items (
    purchase_request_id, name, unit, plan_quantity, requested_quantity, approved_quantity, ordered_quantity, remaining_quantity, item_status
  ) VALUES (
    v_req_id, 'Cáp điện Test', 'm', 100, 100, 100, 100, 100, 'Chưa đặt'
  ) RETURNING id INTO v_item_id;

  -- TEST 1: Người tạo tự kiểm tra -> PHẢI LỖI
  PERFORM set_config('request.jwt.claim.sub', v_creator_uid::TEXT, true);
  BEGIN
    PERFORM public.transition_purchase_request(v_req_id, 'CHECK', 1, 'Self check');
    RAISE EXCEPTION 'FAIL: Self-check should have failed!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%không được tự kiểm tra%' THEN RAISE; END IF;
  END;

  -- TEST 2: Sai người kiểm tra -> PHẢI LỖI
  PERFORM set_config('request.jwt.claim.sub', v_other_uid::TEXT, true);
  BEGIN
    PERFORM public.transition_purchase_request(v_req_id, 'CHECK', 1, 'Wrong checker');
    RAISE EXCEPTION 'FAIL: Wrong checker should have failed!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%không phải người kiểm tra%' THEN RAISE; END IF;
  END;

  -- TEST 3: Đúng checker xác nhận kiểm tra -> version = 2, status = CHECKED_WAITING_APPROVAL
  PERFORM set_config('request.jwt.claim.sub', v_checker_uid::TEXT, true);
  v_res := public.transition_purchase_request(v_req_id, 'CHECK', 1, 'OK check');
  ASSERT (v_res->>'status') = 'CHECKED_WAITING_APPROVAL', 'Expected CHECKED_WAITING_APPROVAL';
  ASSERT (v_res->>'version')::INT = 2, 'Expected version 2';

  -- TEST 4: Bấm đồng thời / stale version (expected_version = 1) -> PHẢI LỖI
  PERFORM set_config('request.jwt.claim.sub', v_reviewer_uid::TEXT, true);
  BEGIN
    PERFORM public.transition_purchase_request(v_req_id, 'APPROVE', 1, 'Stale approve');
    RAISE EXCEPTION 'FAIL: Stale version should have failed!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%version%' THEN RAISE; END IF;
  END;

  -- TEST 5: Đúng reviewer duyệt (version = 2) -> APPROVED (version = 3), rồi ORDER -> ORDERED (version = 4)
  v_res := public.transition_purchase_request(v_req_id, 'APPROVE', 2, 'Approved');
  ASSERT (v_res->>'status') = 'APPROVED', 'Expected APPROVED';
  v_res := public.transition_purchase_request(v_req_id, 'ORDER', 3, 'Ordered', NULL, '{"poCode":"PO-TEST-001","supplierName":"NCC Test","totalAmount":5000000}'::JSONB);
  ASSERT (v_res->>'status') = 'ORDERED', 'Expected ORDERED';

  -- TEST 6: Nhận hàng một phần (40 / 100) theo mô hình Kho chung -> Chuyển kho dự án
  PERFORM set_config('request.jwt.claim.sub', v_other_uid::TEXT, true);
  v_res := public.confirm_purchase_goods_receipt(
    v_req_id, 4, CURRENT_DATE, 'general_then_transfer', 'Nhận đợt 1',
    jsonb_build_array(jsonb_build_object('id', v_item_id::TEXT, 'receivedQuantity', 40))
  );
  ASSERT (v_res->>'status') = 'PARTIAL_RECEIVED', 'Expected PARTIAL_RECEIVED after 40/100';

  -- TEST 7: Nhận vượt quá số còn lại (70 > 60) -> PHẢI LỖI và ROLLBACK toàn bộ
  BEGIN
    PERFORM public.confirm_purchase_goods_receipt(
      v_req_id, 5, CURRENT_DATE, 'project_direct', 'Over receive',
      jsonb_build_array(jsonb_build_object('id', v_item_id::TEXT, 'receivedQuantity', 70))
    );
    RAISE EXCEPTION 'FAIL: Over-receive should have failed!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%vượt quá số còn chờ nhận%' THEN RAISE; END IF;
  END;

  -- Verify no partial receipt was committed by failed over-receive
  SELECT COUNT(*) INTO v_receipt_count FROM public.goods_receipts WHERE purchase_request_id = v_req_id;
  ASSERT v_receipt_count = 1, 'Expected exactly 1 goods_receipt after failed over-receive';

  -- TEST 8: Nhận đủ phần còn lại (60 / 60) -> RECEIVED & kiểm tra liên kết inventory_transactions
  v_res := public.confirm_purchase_goods_receipt(
    v_req_id, 5, CURRENT_DATE, 'project_direct', 'Nhận đợt 2 đủ',
    jsonb_build_array(jsonb_build_object('id', v_item_id::TEXT, 'receivedQuantity', 60))
  );
  ASSERT (v_res->>'status') = 'RECEIVED', 'Expected RECEIVED after 100/100';

  SELECT COUNT(*) INTO v_tx_count
  FROM public.inventory_transactions
  WHERE purchase_request_id = v_req_id AND goods_receipt_id IS NOT NULL;
  ASSERT v_tx_count >= 4, 'Expected linked inventory_transactions (2 from general_then_transfer + 1 project import đợt 1 + 1 project import đợt 2)';

  RAISE NOTICE 'ALL PURCHASE REQUEST RPC & WAREHOUSE INTEGRATION TESTS PASSED!';
END $$;

ROLLBACK;
