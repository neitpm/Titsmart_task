const ExcelJS = require('exceljs');
const path = require('path');

async function main() {
  const root = 'd:\\HỆ THỐNG QUẢN LÝ CÔNG VIỆC-web-app-titsmart';
  const source = path.join(root, 'Bao_cao_ke_hoach_va_du_toan.xlsx');
  const destination = path.join(root, 'Bao_cao_ke_hoach_va_du_toan_cap_nhat_anh_gia.xlsx');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(source);

  let ws = wb.getWorksheet('4. Điều chỉnh & Điều khoản');
  if (ws) wb.removeWorksheet(ws.id);

  ws = wb.addWorksheet('4. Điều chỉnh & Điều khoản', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });

  ws.mergeCells('A1:E1');
  ws.getCell('A1').value = 'CÁC HẠNG MỤC CẦN CHỐT BỔ SUNG SAU ĐÁNH GIÁ SOURCE CODE';
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:E2');
  ws.getCell('A2').value = 'Chỉ là điều khoản và điểm kiểm soát đề xuất; chưa phải cam kết kỹ thuật hoặc chênh lệch chi phí đã ký.';
  ws.getCell('A2').alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  ws.getCell('A2').font = { italic: true, color: { argb: 'FF666666' } };
  ws.getRow(2).height = 30;

  ws.addRow([]);
  const headers = ['STT', 'Hạng mục', 'Nội dung cần bổ sung/chốt', 'Ảnh hưởng phạm vi', 'Đề xuất xử lý'];
  ws.addRow(headers);
  const headerRow = ws.getRow(4);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  headerRow.height = 32;

  const rows = [
    [1, 'Mức hoàn thiện source', 'Xem khoảng 55–60% là con số ước tính ban đầu; cần xác nhận bằng checklist chức năng và demo thực tế từng module.', 'Hữu ích cho dự kiến đầu tư, không nên dùng làm cam kết số liệu nghiệm thu.', 'Chốt lại sau buổi demo/UAT và checklist khách hàng.'],
    [2, 'Migration dữ liệu', 'Chuyển dữ liệu Excel/phần mềm cũ: dự án, nhân sự, kho, công nợ, tài liệu và lịch sử.', 'Có thể phát sinh effort dữ liệu ngoài phạm vi triển khai phần mềm.', 'Định dạng mẫu, quy tắc làm sạch dữ liệu, số lần import và xử lý lệch dữ liệu.'],
    [3, 'UAT & sửa lỗi', 'Biên soạn kịch bản nghiệm thu, test luồng end-to-end, sửa lỗi và xử lý phản hồi.', 'Thường chiếm 10–15% effort tổng thể.', 'Tách 1–2 tuần cho UAT và ký biên bản trước khi bảo trì.'],
    [4, 'Phân quyền & kiểm soát thay đổi', 'Phân quyền chi tiết theo vai trò, audit log, lịch sử thay đổi và khóa dữ liệu quan trọng.', 'Có thể ảnh hưởng đến thiết kế nghiệp vụ và bảo mật.', 'Chốt ma trận quyền trong GĐ1 và test ở GĐ cuối.'],
    [5, 'Bảo mật & phục hồi', 'Bảo vệ API, phân tách dữ liệu công ty, backup, phục hồi và quy trình xử lý sự cố.', 'Cần cấu hình hạ tầng và quy trình vận hành rõ ràng.', 'Chốt mức RPO/RTO, backup định kỳ và quyền truy cập server.'],
    [6, 'Đào tạo & tài liệu', 'Đào tạo admin, kế toán, nhân sự, kho, kỹ thuật và người dùng cuối.', 'Ảnh hưởng thời gian go-live và tỷ lệ sử dụng hệ thống.', 'Giao hồ sơ hướng dẫn, video thao tác và ít nhất 1 vòng đào tạo.'],
    [7, 'Tích hợp bên thứ ba', 'MISA/1C, hóa đơn điện tử, tài liệu API và quy trình xác thực dữ liệu.', 'Có thể phát sinh chi phí, thời gian chờ và thay đổi API.', 'Lấy tài liệu API xác nhận trước GĐ4; tách hợp đồng nếu đối tác thu phí riêng.'],
    [8, 'CRM & Sản xuất', 'Chốt luồng Found→Bid→Dự trù→Win/Fail; BOM, LSX, PĐX, tiến độ xưởng và giá thành.', 'Đây là các module xây mới và rủi ro thay đổi nghiệp vụ cao.', 'Chốt sơ đồ luồng, mẫu dữ liệu và tiêu chí nghiệm thu trước khi lập trình.'],
    [9, 'Shop Drawing/RFI', 'Quy trình Revision, Submitted/Approved/Revise/Resubmit và sổ RFI.', 'Liên quan kiểm soát tài liệu và quyền duyệt nhiều cấp.', 'Bắt đầu bằng bản mô phỏng luồng, phân quyền và lưu trữ phiên bản.'],
    [10, 'VAT & thanh toán', 'VAT, thanh toán theo giai đoạn, nghiệm thu, bảo hành và chi phí phát sinh ngoài phạm vi.', 'Ảnh hưởng hồ sơ ký kết và dòng tiền.', 'Nêu rõ chưa bao gồm VAT và chốt điều khoản thay đổi/development outside scope.'],
    [11, 'Hạ tầng & dung lượng', 'Số tài khoản, dung lượng ảnh/tài liệu, băng thông, uptime và thời gian khôi phục.', 'Chi phí Supabase/Storage có thể tăng theo usage thực tế.', 'Chốt số lượng user, GB storage và hạn mức để giám sát hàng tháng.'],
    [12, 'SLA bảo trì', 'Giám sát, backup, vá lỗi Web/Windows/Android và thời gian phản hồi sự cố.', 'Ảnh hưởng chi phí vận hành 36–60 triệu/năm.', 'Chốt giờ hỗ trợ, kênh tiếp nhận, mức độ ưu tiên và thời gian xử lý.']
  ];

  rows.forEach((row) => ws.addRow(row));
  const firstDataRow = 5;
  const lastDataRow = firstDataRow + rows.length - 1;

  ws.getRows(firstDataRow, rows.length).forEach((row, idx) => {
    row.height = 44;
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD9E2F3' } },
        left: { style: 'thin', color: { argb: 'FFD9E2F3' } },
        bottom: { style: 'thin', color: { argb: 'FFD9E2F3' } },
        right: { style: 'thin', color: { argb: 'FFD9E2F3' } }
      };
    });
    if (idx % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F9FC' } };
      });
    }
  });

  ws.columns = [
    { width: 8 },
    { width: 26 },
    { width: 48 },
    { width: 42 },
    { width: 42 }
  ];

  ws.getCell(`A${lastDataRow + 2}`).value = 'KẾT LUẬN';
  ws.mergeCells(`A${lastDataRow + 2}:B${lastDataRow + 2}`);
  ws.getCell(`A${lastDataRow + 2}`).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getCell(`A${lastDataRow + 2}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF70AD47' } };
  ws.getCell(`A${lastDataRow + 2}`).alignment = { horizontal: 'center' };
  ws.mergeCells(`C${lastDataRow + 2}:E${lastDataRow + 2}`);
  ws.getCell(`C${lastDataRow + 2}`).value = 'Khung 155–225 triệu / 10–11 tuần là hợp lý cho báo cáo sơ bộ. Phải chốt checklist nghiệm thu, migration, UAT, SLA và các điều khoản phát sinh trước khi ký cam kết cuối.';
  ws.getCell(`C${lastDataRow + 2}`).alignment = { wrapText: true, vertical: 'middle' };
  ws.getRow(lastDataRow + 2).height = 42;

  await wb.xlsx.writeFile(destination);
  console.log(destination);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
