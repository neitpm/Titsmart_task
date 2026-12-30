import React, { useMemo, useState } from 'react';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { Modal } from '../components/common/Modal';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { CustomSelect } from '@/components/common/CustomSelect';

const cleanText = (value?: string) => {
  if (!value) return '';

  const replacements: Array<[string, string]> = [
    ['Sá»±', 'Sự'], ['cá»‘', 'cố'], ['bÃ¡o', 'báo'], ['vá»', 'về'],
    ['Má»›i', 'Mới'], ['ghi nháº­n', 'ghi nhận'], ['Äang', 'Đang'], ['xá»­ lÃ½', 'xử lý'],
    ['ÄÃ£', 'Đã'], ['giáº£i quyáº¿t', 'giải quyết'], ['HoÃ n thÃ nh', 'Hoàn thành'],
    ['MÃ´ táº£', 'Mô tả'], ['tá»«', 'từ'], ['hiá»‡n trÆ°á»ng', 'hiện trường'],
    ['NgÆ°á»i', 'Người'], ['cÃ¡o', 'cáo'], ['Chá»‰ Ä‘áº¡o', 'Chỉ đạo'],
    ['Ban Quáº£n LÃ½', 'Ban Quản lý'], ['Nháº­t kÃ½', 'Nhật ký'], ['Gá»­i', 'Gửi'],
    ['thÃ´ng bÃ¡o', 'thông báo'], ['Ká»¹ sÆ°', 'Kỹ sư'], ['ChÆ°a chá»n', 'Chưa chọn'],
    ['VÆ°á»›ng', 'Vướng'], ['máº¯c', 'mắc'], ['thi cÃ´ng', 'thi công'],
    ['cÃ´ng', 'công'], ['trÃ¬nh', 'trình'], ['Ä‘Ã¡nh dáº¥u', 'đánh dấu'],
    ['Ä‘Æ°á»£c', 'được'], ['Ä‘áº¡o', 'đạo'], ['ná»™i dung', 'nội dung'],
    ['trá»±c tiáº¿p', 'trực tiếp'], ['báº£o trÃ¬', 'bảo trì'],
  ];

  return replacements.reduce((text, [from, to]) => text.split(from).join(to), value);
};

const IssuePhoto: React.FC<{ src: string; title: string; className: string; iconClassName?: string }> = ({
  src,
  title,
  className,
  iconClassName = 'text-lg',
}) => {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div className={`${className} bg-slate-100 text-slate-500 flex items-center justify-center`} title={cleanText(title)}>
        <span className={`material-symbols-outlined ${iconClassName}`}>image_not_supported</span>
      </div>
    );
  }

  return <img src={src} alt="" className={className} onError={() => setHasError(true)} />;
};

export const IssueResolutionPage: React.FC = () => {
  const issues = useRealtimeStore(state => state.issues);
  const projects = useRealtimeStore(state => state.projects);
  const addIssue = useRealtimeStore(state => state.addIssue);
  const addDirective = useRealtimeStore(state => state.addDirective);
  const updateIssueStatus = useRealtimeStore(state => state.updateIssueStatus);
  const user = useAuthStore(s => s.user);
  const appViewMode = useUIStore(s => s.appViewMode);

  const [selectedIssueId, setSelectedIssueId] = useState<string>(issues[0]?.id || '');
  const [directiveText, setDirectiveText] = useState('');
  const [notifyClient, setNotifyClient] = useState(true);

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isMobileDetailOpen, setIsMobileDetailOpen] = useState(false);
  const [newProjectCode, setNewProjectCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<'CRITICAL' | 'WARNING' | 'STANDARD'>('WARNING');
  const [newLocation, setNewLocation] = useState('');
  const [isSubmittingIssue, setIsSubmittingIssue] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');

  const selectedIssue = issues.find((issue) => issue.id === selectedIssueId) || issues[0];

  const filteredIssues = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return issues.filter(issue => {
      const matchStatus = filterStatus === 'all' || issue.status === filterStatus;
      const matchPriority = filterPriority === 'all' || issue.priority === filterPriority;
      const matchSearch = !q ||
        cleanText(issue.title).toLowerCase().includes(q) ||
        cleanText(issue.location).toLowerCase().includes(q) ||
        cleanText(issue.assignedTo).toLowerCase().includes(q);
      return matchStatus && matchPriority && matchSearch;
    });
  }, [issues, searchTerm, filterStatus, filterPriority]);

  const handleSendDirective = (event: React.FormEvent) => {
    event.preventDefault();
    if (!directiveText.trim() || !selectedIssue) return;

    addDirective(selectedIssue.id, directiveText);
    setDirectiveText('');
    alert('Đã phát chỉ đạo giải quyết sự cố tới hiện trường!');
  };

  const handleResolveTicket = async () => {
    if (!selectedIssue) return;
    try {
      await updateIssueStatus(selectedIssue.id, 'RESOLVED');
      alert(`Sự cố ${selectedIssue.incidentCode} đã được đánh dấu HOÀN THÀNH xử lý!`);
    } catch (err: any) {
      alert(err?.message || 'Không thể đóng sự cố này (kiểm tra quyền RESOLVE_ISSUES).');
    }
  };

  const handleCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || isSubmittingIssue) return;
    setIsSubmittingIssue(true);
    try {
      const proj = projects.find((p) => p.code === newProjectCode);
      const actor = user?.name || user?.username || 'Nhân sự';
      const nowTime = new Date().toLocaleString('vi-VN');
      const incidentCode = `SC-${String(Date.now()).slice(-6)}`;
      const issuePayload: any = {
        incidentCode,
        title: newTitle.trim(),
        description: newDesc.trim() || newTitle.trim(),
        priority: newPriority,
        status: 'OPEN',
        projectCode: proj?.code || newProjectCode || '',
        projectName: proj?.name || '',
        location: newLocation.trim() || proj?.location || 'Công trình',
        reportedBy: actor,
        reportedTime: nowTime,
        assignedTo: proj?.managerName || actor,
        photos: [],
        timelineLogs: [
          {
            id: `log-${Date.now()}`,
            time: nowTime,
            author: actor,
            message: 'Khởi tạo sự cố mới',
          },
        ],
      };
      await addIssue(issuePayload);
      setNewTitle('');
      setNewDesc('');
      setNewLocation('');
      setNewPriority('WARNING');
      setIsReportModalOpen(false);
    } catch (err: any) {
      alert(err?.message || 'Không thể tạo sự cố mới (kiểm tra quyền CREATE_ISSUES).');
    } finally {
      setIsSubmittingIssue(false);
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'OPEN') return 'Mới ghi nhận';
    if (status === 'PROCESSING') return 'Đang xử lý';
    return 'Đã giải quyết';
  };

  return (
    <div className="h-full overflow-hidden bg-slate-50 flex flex-col">
      <section className="bg-white border-b border-slate-200 shadow-xs pl-5 pr-16 md:pr-20 py-3 flex items-center justify-between gap-4 flex-shrink-0">
        <div className="flex items-center gap-2">
          <MobileMenuTrigger />
          <h2 className="page-title text-lg font-extrabold text-slate-900 border-l-4 border-primary pl-2 uppercase">Xử lý sự cố</h2>
        </div>
        <button
          type="button"
          onClick={() => setIsReportModalOpen(true)}
          className="px-3 py-1.5 rounded-none bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[16px]">add</span>
          <span>+ Tạo sự cố</span>
        </button>
      </section>

      {/* MOBILE ISSUE RESOLUTION SCREEN (Master Spec Redesign) */}
      <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2.5 pb-20 custom-scrollbar">
        {/* Filter Chips */}
        <div className="bg-white border border-slate-200 rounded-none p-2.5 shadow-2xs space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
            <button
              type="button"
              onClick={() => setFilterStatus('all')}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                filterStatus === 'all' ? 'bg-primary text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Tất cả ({issues.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('OPEN')}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                filterStatus === 'OPEN' ? 'bg-rose-600 text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Mới ghi nhận
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('PROCESSING')}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                filterStatus === 'PROCESSING' ? 'bg-amber-600 text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Đang xử lý
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('RESOLVED')}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                filterStatus === 'RESOLVED' ? 'bg-emerald-600 text-white shadow-2xs' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Đã giải quyết
            </button>
          </div>
        </div>

        {filteredIssues.length === 0 ? (
          <div className="py-12 text-center text-slate-500 bg-white rounded-none border border-slate-200 shadow-2xs">
            <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
              report_problem
            </span>
            <span className="text-xs font-medium">Không tìm thấy sự cố nào.</span>
          </div>
        ) : (
          filteredIssues.map((issue) => {
            const priorityColor = issue.priority === 'CRITICAL' ? 'text-rose-600' : issue.priority === 'WARNING' ? 'text-amber-600' : 'text-blue-600';
            const statusColor = issue.status === 'OPEN' ? 'bg-rose-50 text-rose-700 border-rose-200' : issue.status === 'PROCESSING' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200';

            return (
              <div
                key={issue.id}
                onClick={() => {
                  setSelectedIssueId(issue.id);
                  setIsMobileDetailOpen(true);
                }}
                className="bg-white border border-slate-200 rounded-none p-3.5 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
              >
                {/* Row 1: Code & Title */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <span className={`material-symbols-outlined text-lg ${priorityColor} shrink-0`}>error</span>
                    <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                      {cleanText(issue.title)}
                    </h4>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${statusColor}`}>
                    {statusLabel(issue.status)}
                  </span>
                </div>

                {/* Row 2: Location & ReportedBy */}
                <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded-none border border-slate-100 font-mono">
                  <span>{cleanText(issue.location) || 'Công trình'}</span>
                  <span>👤 {cleanText(issue.reportedBy) || 'Kỹ sư'}</span>
                </div>

                {/* Row 3: Photo & Time */}
                <div className="flex items-center justify-between text-[10.5px] text-slate-500 pt-0.5">
                  <span className="font-mono">📅 {cleanText(issue.reportedTime)}</span>
                  <span className="font-bold text-primary">Xem chi tiết & Chỉ đạo →</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* FAB FOR MOBILE (Báo cáo sự cố mới) */}
      <div className="md:hidden fixed bottom-[calc(env(safe-area-inset-bottom,0px)+64px)] right-4 z-40">
        <button
          type="button"
          onClick={() => setIsReportModalOpen(true)}
          className="w-12 h-12 rounded-none bg-rose-600 text-white shadow-xl flex items-center justify-center cursor-pointer active:scale-90 transition-transform"
          title="Báo cáo sự cố mới"
        >
          <span className="material-symbols-outlined text-2xl">report_gmailerrorred</span>
        </button>
      </div>

      {/* MOBILE ISSUE DETAIL SHEET */}
      {isMobileDetailOpen && selectedIssue && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setIsMobileDetailOpen(false)} />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-3.5 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <span className="font-mono text-xs font-bold text-primary">{selectedIssue.incidentCode}</span>
                <h3 className="text-sm font-bold text-slate-900 leading-tight">{cleanText(selectedIssue.title)}</h3>
              </div>
              <button type="button" onClick={() => setIsMobileDetailOpen(false)} className="p-1 text-slate-500 hover:text-slate-600">
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Photo & Description */}
            <div className="space-y-2">
              <div className="h-44 w-full rounded-none overflow-hidden border border-slate-200 bg-slate-100">
                <IssuePhoto src={selectedIssue.photoUrl} title={selectedIssue.title} className="w-full h-full object-cover" />
              </div>
              <div className="bg-slate-50 p-2.5 rounded-none border border-slate-100 text-xs text-slate-700 italic">
                "{cleanText(selectedIssue.description)}"
              </div>
            </div>

            {/* Actions: Mark Processing / Resolve */}
            <div className="flex items-center gap-2 pt-1">
              {selectedIssue.status !== 'PROCESSING' && (
                <button
                  type="button"
                  onClick={() => {
                    updateIssueStatus(selectedIssue.id, 'PROCESSING');
                    setIsMobileDetailOpen(false);
                  }}
                  className="flex-1 py-2 bg-amber-50 border border-amber-200 text-amber-800 font-bold text-xs rounded-none active:scale-95 transition-all"
                >
                  Đang xử lý
                </button>
              )}
              {selectedIssue.status !== 'RESOLVED' && (
                <button
                  type="button"
                  onClick={() => {
                    handleResolveTicket();
                    setIsMobileDetailOpen(false);
                  }}
                  className="flex-1 py-2 bg-emerald-600 text-white font-bold text-xs rounded-none shadow-2xs active:scale-95 transition-all"
                >
                  Đã giải quyết
                </button>
              )}
            </div>

            {/* Directive Form */}
            <form onSubmit={handleSendDirective} className="bg-slate-50 border border-slate-200 rounded-none p-3 space-y-2">
              <span className="text-xs font-bold text-primary block">Phát chỉ đạo xử lý</span>
              <textarea
                required
                rows={2}
                value={directiveText}
                onChange={(e) => setDirectiveText(e.target.value)}
                placeholder="Nhập nội dung chỉ đạo..."
                className="w-full p-2 bg-white border border-slate-200 rounded-none text-xs focus:outline-none focus:border-primary"
              />
              <button type="submit" className="w-full py-2 bg-primary text-white font-bold text-xs rounded-none shadow-2xs">
                Gửi chỉ đạo
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DESKTOP 2-COLUMN VIEW */}
      <div className="hidden md:flex min-h-0 flex-1 overflow-hidden">
      <section className="w-80 border-r border-slate-200 bg-white flex flex-col flex-shrink-0">
        <div className="p-4 border-b border-slate-100 flex flex-col gap-3 bg-slate-50">
          <span className="text-sm font-extrabold text-slate-800 tracking-tight">Sự cố báo về <span className="text-primary">({filteredIssues.length})</span></span>
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm sự cố, địa điểm..."
            className="w-full px-3 py-2 border border-slate-200 rounded-none text-xs focus:ring-2 focus:ring-primary focus:outline-none bg-white"
          />
          <div className="flex gap-2">
            <CustomSelect value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="flex-1 border border-slate-200 px-2 py-1.5 rounded-md text-[11px] font-bold text-slate-700 focus:outline-none bg-white">
              <option value="all">Tất cả trạng thái</option>
              <option value="OPEN">Mới ghi nhận</option>
              <option value="PROCESSING">Đang xử lý</option>
              <option value="RESOLVED">Đã giải quyết</option>
            </CustomSelect>
            <CustomSelect value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} className="flex-1 border border-slate-200 px-2 py-1.5 rounded-md text-[11px] font-bold text-slate-700 focus:outline-none bg-white">
              <option value="all">Tất cả mức độ</option>
              <option value="CRITICAL">Critical</option>
              <option value="WARNING">Warning</option>
              <option value="STANDARD">Standard</option>
            </CustomSelect>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
          {filteredIssues.map((issue) => {
            const isSelected = issue.id === selectedIssueId;
            return (
              <div
                key={issue.id}
                onClick={() => setSelectedIssueId(issue.id)}
                className={`${appViewMode === 'compact_grid' || appViewMode === 'table' ? 'p-2.5' : 'p-3.5'} hover:bg-slate-50 transition-colors cursor-pointer border-l-4 ${
                  issue.priority === 'CRITICAL' ? 'border-red-500' : issue.priority === 'WARNING' ? 'border-amber-500' : 'border-blue-500'
                } ${isSelected ? 'bg-blue-50/60' : 'bg-white'}`}
              >
                <div className="flex gap-3">
                  <IssuePhoto src={issue.photoUrl} title={issue.title} className="w-14 h-14 rounded-none object-cover flex-shrink-0 border border-slate-200" />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-xs text-slate-900 truncate">{cleanText(issue.title)}</h4>
                    <span className="text-[10px] text-slate-500 font-mono block mt-0.5">{cleanText(issue.reportedTime)}</span>
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] font-bold">
                      <span className={`w-1.5 h-1.5 rounded-full ${issue.status === 'OPEN' ? 'bg-red-500' : issue.status === 'PROCESSING' ? 'bg-amber-500' : 'bg-emerald-600'}`}></span>
                      <span className={issue.status === 'OPEN' ? 'text-red-600' : issue.status === 'PROCESSING' ? 'text-amber-600' : 'text-emerald-700'}>{statusLabel(issue.status)}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {selectedIssue ? (
        <section className="flex-1 bg-slate-50 flex flex-col overflow-y-auto custom-scrollbar p-4">
          <div className="max-w-4xl mx-auto w-full space-y-4">
            <div className="bg-white border border-slate-200 p-5 rounded-none flex justify-between items-center shadow-xs">
              <div>
                <span className="px-2 py-0.5 bg-slate-100 font-mono text-[11px] font-bold text-slate-600 rounded">{selectedIssue.incidentCode}</span>
                <h2 className="text-lg font-extrabold text-slate-900 mt-1">{cleanText(selectedIssue.title)}</h2>
                <span className="text-xs text-slate-500">{cleanText(selectedIssue.location)}</span>
              </div>
              {selectedIssue.status !== 'RESOLVED' && (
                <button onClick={handleResolveTicket} className="bg-primary text-white px-4 py-2 rounded-none text-[13px] font-bold hover:opacity-90 transition-all shadow-xs">
                  Hoàn thành xử lý
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 p-2 rounded-none h-64 overflow-hidden shadow-xs">
                <IssuePhoto src={selectedIssue.photoUrl} title={selectedIssue.title} className="w-full h-full object-cover rounded-none" iconClassName="text-4xl" />
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-none shadow-xs flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase">Mô tả sự cố từ hiện trường</span>
                  <p className="text-xs text-slate-700 leading-relaxed italic mt-2">"{cleanText(selectedIssue.description)}"</p>
                </div>
                <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
                  Người báo cáo: <strong className="text-slate-800 font-bold">{cleanText(selectedIssue.reportedBy)}</strong>
                </div>
              </div>
            </div>

            <form onSubmit={handleSendDirective} className="bg-white border border-slate-200 rounded-none p-4 shadow-xs space-y-3">
              <span className="text-[13px] font-bold text-primary block">Chỉ đạo xử lý của Ban Quản lý</span>
              <textarea
                required
                rows={3}
                value={directiveText}
                onChange={(event) => setDirectiveText(event.target.value)}
                placeholder="Nhập nội dung chỉ đạo thi công/bảo trì trực tiếp..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-none text-xs focus:ring-2 focus:ring-primary focus:bg-white focus:outline-none"
              />

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600">
                  <input type="checkbox" checked={notifyClient} onChange={(event) => setNotifyClient(event.target.checked)} className="w-3.5 h-3.5 rounded text-primary border-slate-300 focus:ring-primary" />
                  <span>Gửi thông báo Push tới Mobile App Kỹ sư</span>
                </label>

                <button type="submit" className="bg-primary text-white px-4 py-1.5 rounded-none text-[13px] font-bold hover:opacity-90 shadow-xs">Gửi chỉ đạo</button>
              </div>
            </form>

            <div className="bg-white border border-slate-200 rounded-none p-4 shadow-xs space-y-3">
              <span className="text-[13px] font-bold text-slate-700 block">Nhật ký xử lý</span>
              <div className="space-y-3 text-xs">
                {selectedIssue.timelineLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-3">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0"></span>
                    <div>
                      <span className="font-mono text-[10px] text-slate-500">{cleanText(log.time)}</span>
                      <p className="text-slate-800 font-medium">{cleanText(log.author)}: {cleanText(log.message)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">Chưa chọn sự cố</div>
      )}
      </div>

      <Modal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        title="Tạo sự cố / Vấn đề mới"
        icon="report_problem"
        size="md"
      >
        <form onSubmit={handleCreateIssue} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dự án</label>
              <CustomSelect
                value={newProjectCode}
                onChange={(e) => setNewProjectCode(e.target.value)}
                className="w-full"
              >
                <option value="">-- Chọn dự án --</option>
                {projects.map((p) => (
                  <option key={p.code || p.id} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mức độ ưu tiên</label>
              <CustomSelect
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as any)}
                className="w-full"
              >
                <option value="CRITICAL">Khẩn cấp</option>
                <option value="WARNING">Cảnh báo</option>
                <option value="STANDARD">Thông thường</option>
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tiêu đề sự cố *</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="VD: Thiếu vật tư đầu nối tủ điện tầng 2..."
              className="w-full h-9 px-3 rounded-none border border-slate-200 text-xs focus:border-[#002060] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Vị trí / Hạng mục</label>
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="VD: Trạm biến áp / Khu A..."
              className="w-full h-9 px-3 rounded-none border border-slate-200 text-xs focus:border-[#002060] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả chi tiết</label>
            <textarea
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mô tả nguyên nhân, ảnh hưởng và đề xuất xử lý..."
              className="w-full px-3 py-2 rounded-none border border-slate-200 text-xs focus:border-[#002060] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsReportModalOpen(false)}
              className="px-3.5 py-2 rounded-none border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isSubmittingIssue}
              className="px-4 py-2 rounded-none bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold shadow-xs disabled:opacity-60 cursor-pointer"
            >
              {isSubmittingIssue ? 'Đang lưu...' : 'Tạo sự cố'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

