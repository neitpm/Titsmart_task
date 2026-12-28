import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission } from '../services/authStore';
import { FileUpload } from '../components/common/FileUpload';
import { createPortal } from 'react-dom';
import { Toast } from '../components/common/Toast';
import { Modal } from '../components/common/Modal';
import { FileViewerItem } from '../components/common/FileViewerItem';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { deleteStorageFiles } from '../utils/fileUploadHelper';

export const ProjectDiagramTab: React.FC = () => {
  const { projectId } = useParams();
  const { user } = useAuthStore();
  const projects = useRealtimeStore(state => state.projects);
  const updateProject = useRealtimeStore(state => state.updateProject);

  const project = projects.find(p => {
    if (!projectId) return false;
    const decodedId = decodeURIComponent(projectId).trim().toLowerCase();
    return p.id?.toLowerCase() === decodedId || 
           p.code?.toLowerCase() === decodedId ||
           p.name?.toLowerCase() === decodedId;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const normalizeDisplayUrl = (rawUrl: string): string =>
    String(rawUrl || '')
      .trim()
      .replace(/http:\/\/(127\.0\.0\.1|localhost):54321/g, `http://${window.location.hostname}:54321`);

  const buildDiagramEntries = (urls: string[], baseName: string, fallbackPrefix: string) => {
    const cleanBase = baseName.trim();
    return urls.map((url, idx) => ({
      url,
      name: urls.length === 1
        ? (cleanBase || fallbackPrefix)
        : (cleanBase ? `${cleanBase} ${idx + 1}` : `${fallbackPrefix} ${idx + 1}`),
    }));
  };

  // Parse saved diagrams from JSON array or comma-separated string
  const savedDiagrams = useMemo<{ url: string; name: string }[]>(() => {
    const raw = String(project?.diagramUrl || '').trim();
    if (!raw) return [];

    let parsed: any[] = [];
    if (raw.startsWith('[')) {
      try {
        const json = JSON.parse(raw);
        if (Array.isArray(json)) parsed = json;
      } catch {}
    }
    if (parsed.length === 0) {
      parsed = raw.split(',').map((u) => u.trim()).filter(Boolean);
    }

    return parsed
      .map((item, idx) => {
        if (typeof item === 'string') {
          return { url: item.trim(), name: `Sơ đồ ${idx + 1}` };
        }
        return {
          url: String(item?.url || '').trim(),
          name: String(item?.name || `Sơ đồ ${idx + 1}`).trim(),
        };
      })
      .filter((item) => Boolean(item.url));
  }, [project?.diagramUrl]);
  
  const [pendingUrls, setPendingUrls] = useState<string[]>([]);
  const [diagramName, setDiagramName] = useState<string>('');
  const [resetKey, setResetKey] = useState<number>(Date.now());
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);

  useEffect(() => {
    let rafId = 0;
    let timerId: number | undefined;
    const resolvePortal = () => {
      const el = document.getElementById('project-header-actions');
      if (el) {
        setPortalNode(el);
        return true;
      }
      return false;
    };
    if (!resolvePortal()) {
      rafId = requestAnimationFrame(() => {
        if (!resolvePortal()) {
          timerId = window.setTimeout(resolvePortal, 80);
        }
      });
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
    };
  }, []);
  
  const [viewerItem, setViewerItem] = useState<{url: string, name: string} | null>(null);
  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'info' | 'warning' }>({ show: false, message: '', type: 'success' });

  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3000);
  };

  const handleUpload = (urls: string | string[]) => {
    const newUrlArray = Array.isArray(urls) ? urls : [urls];
    setPendingUrls(newUrlArray.filter(Boolean));
  };

  const handleOpenEditModal = (idx: number) => {
    setEditingIndex(idx);
    setDiagramName(savedDiagrams[idx].name);
    setPendingUrls([savedDiagrams[idx].url]);
    setResetKey(Date.now());
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setPendingUrls([]);
    setDiagramName('');
    setEditingIndex(null);
    setResetKey(Date.now());
  };

  const handleSave = async () => {
    if (!project || pendingUrls.length === 0) return;
    setIsSaving(true);
    try {
      const oldUrl = editingIndex !== null ? savedDiagrams[editingIndex]?.url : undefined;
      let combinedUrls: string;
      if (editingIndex !== null) {
        const newSaved = [...savedDiagrams];
        const newEntries = buildDiagramEntries(pendingUrls, diagramName, `Sơ đồ ${editingIndex + 1}`);
        newSaved.splice(editingIndex, 1, ...newEntries);
        combinedUrls = JSON.stringify(newSaved);
      } else {
        const newEntries = buildDiagramEntries(pendingUrls, diagramName, 'Sơ đồ mới');
        combinedUrls = JSON.stringify([...savedDiagrams, ...newEntries]);
      }

      const updated = await updateProject(project.id, { diagramUrl: combinedUrls });
      if (!updated) {
        triggerToast('Không thể lưu tài liệu thư viện. Vui lòng thử lại.', 'warning');
      } else {
        if (oldUrl && !pendingUrls.includes(oldUrl)) {
          await deleteStorageFiles([oldUrl]);
        }
        handleCloseModal();
        triggerToast('Lưu sơ đồ dự án thành công!', 'success');
      }
    } catch (err: any) {
      console.error('Failed to save diagram', err);
      triggerToast(`Không thể lưu tài liệu thư viện: ${err?.message || 'Vui lòng thử lại.'}`, 'warning');
    } finally {
      setIsSaving(false);
    }
  };
  
  const handleDelete = (idxToRemove: number) => {
    setDeleteIndex(idxToRemove);
  };

  const confirmDelete = async () => {
    if (deleteIndex === null || !project) return;
    setIsSaving(true);
    try {
      const itemToDelete = savedDiagrams[deleteIndex];
      const newSaved = [...savedDiagrams];
      newSaved.splice(deleteIndex, 1);
      const combinedUrls = newSaved.length > 0 ? JSON.stringify(newSaved) : '';
      const updated = await updateProject(project.id, { diagramUrl: combinedUrls });
      if (!updated) {
        triggerToast('Không thể xóa tài liệu thư viện. Vui lòng thử lại.', 'warning');
      } else {
        if (itemToDelete?.url) {
          await deleteStorageFiles([itemToDelete.url]);
        }
        triggerToast('Đã xóa sơ đồ thành công!', 'success');
      }
    } catch (err: any) {
      console.error('Failed to delete diagram', err);
      triggerToast(`Không thể xóa tài liệu thư viện: ${err?.message || 'Vui lòng thử lại.'}`, 'warning');
    } finally {
      setIsSaving(false);
      setDeleteIndex(null);
    }
  };

  if (!project) {
    return <div className="p-4">Dự án không tồn tại</div>;
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-white overflow-y-auto custom-scrollbar relative">
        {/* Mobile Action Bar */}
        {hasPermission(user, 'MANAGE_PROJECT_DIAGRAM') && (
          <div className="md:hidden flex items-center justify-between px-4 py-2 border-b border-slate-100 bg-white">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Thư viện dự án</span>
            <button 
              onClick={() => { setEditingIndex(null); setDiagramName(''); setPendingUrls([]); setResetKey(Date.now()); setIsModalOpen(true); }}
              title="Tải lên Thư viện"
              className="h-8 w-8 bg-primary text-white font-bold text-xs rounded-none hover:bg-blue-800 active:scale-95 transition-all shadow-xs flex items-center justify-center cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">add_a_photo</span>
            </button>
          </div>
        )}

        <div className="flex flex-col gap-4 flex-1 p-4 md:p-5">
          
          {savedDiagrams.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {savedDiagrams.map((item, idx) => {
                const url = item.url;
                const name = item.name;
                const isPdf = url.toLowerCase().includes('.pdf');
                
                return (
                  <div key={idx} className="border border-slate-200 bg-slate-50 rounded-none overflow-hidden shadow-sm flex flex-col relative group">
                    <div className="px-3 py-1.5 border-b border-slate-200/60 bg-white flex items-center justify-between z-20 relative">
                      <span className="text-sm font-bold text-slate-700 truncate mr-2" title={url}>{name}</span>
                      
                      <div className="flex items-center gap-1 shrink-0">
                        {hasPermission(user, 'MANAGE_PROJECT_DIAGRAM') && (
                          <>
                            <button onClick={(e) => { e.stopPropagation(); handleOpenEditModal(idx); }} className="text-slate-500 hover:text-primary p-1.5 rounded-none hover:bg-slate-100 transition-colors" title="Đổi tên">
                              <span className="material-symbols-outlined text-[18px] block">edit</span>
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); handleDelete(idx); }} className="text-slate-500 hover:text-rose-500 p-1.5 rounded-none hover:bg-rose-50 transition-colors" title="Xóa tài liệu">
                              <span className="material-symbols-outlined text-[18px] block">delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const displayUrl = normalizeDisplayUrl(url);
                      return (
                        <div className="h-64 flex justify-center items-center p-2 relative overflow-hidden bg-white/50 cursor-pointer group-hover:bg-slate-100 transition-colors" onClick={() => setViewerItem({url: displayUrl, name})} title="Nhấn để xem">
                          {(!isPdf || displayUrl.startsWith('data:image/') || displayUrl.startsWith('blob:')) ? (
                            <img src={displayUrl} alt={name} className="w-full h-full object-contain rounded" />
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-2 p-4 text-center text-slate-500 w-full h-full bg-slate-50/80 rounded border border-slate-200/80 hover:bg-slate-100/80 transition-colors">
                              <span className="material-symbols-outlined text-5xl text-rose-500">picture_as_pdf</span>
                              <span className="text-xs font-bold text-slate-700 max-w-[90%] truncate">{name}</span>
                              <span className="text-[11px] text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200 shadow-2xs">Nhấn để xem PDF</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-16 flex-1 flex flex-col items-center justify-center text-slate-500 bg-slate-50/50">
              <span className="material-symbols-outlined text-6xl mb-4 text-slate-300">photo_library</span>
              <p className="font-medium text-slate-500 text-lg">Chưa có tài liệu thư viện nào</p>
              <p className="text-sm text-slate-500 mt-2">Hãy bấm vào nút Tải lên Thư viện để thêm mới</p>
            </div>
          )}

          {/* Desktop Portal Button to trigger Modal */}
          {hasPermission(user, 'MANAGE_PROJECT_DIAGRAM') && portalNode && createPortal(
            <button 
              onClick={() => { setEditingIndex(null); setDiagramName(''); setPendingUrls([]); setResetKey(Date.now()); setIsModalOpen(true); }}
              className="hidden md:flex h-[36px] px-4 bg-primary text-white font-bold text-sm rounded-none hover:bg-blue-800 transition-colors shadow-sm items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add_a_photo</span>
              Tải lên Thư viện
            </button>,
            portalNode
          )}

                    {/* The Upload Modal */}
          <Modal isOpen={isModalOpen} onClose={handleCloseModal} title={editingIndex !== null ? 'Cập nhật tài liệu' : 'Upload tài liệu Thư viện'} icon="add_a_photo">
            <div className="flex flex-col gap-4 py-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Dự án</label>
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-100 rounded-none text-slate-500 cursor-not-allowed">
                  {project.name}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Tên sơ đồ</label>
                <input 
                  type="text" 
                  placeholder="Nhập tên sơ đồ (vd: Sơ đồ nguyên lý...)"
                  value={diagramName}
                  onChange={(e) => setDiagramName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-none focus:ring-2 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Thư viện *</label>
                <div className="w-full">
                  <FileUpload 
                    key={resetKey}
                    label=""
                    buttonText={editingIndex !== null ? "Tải lại sơ đồ (Thay thế)" : "Tải sơ đồ"}
                    buttonIcon="add_photo_alternate"
                    variant="light"
                    multiple={true}
                    value={pendingUrls} 
                    onChange={handleUpload} 
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-slate-200">
                <button 
                  onClick={handleCloseModal}
                  disabled={isSaving}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-none hover:bg-slate-200 disabled:opacity-50 transition-colors"
                >
                  Hủy
                </button>
                <button 
                  onClick={handleSave} 
                  disabled={isSaving || pendingUrls.length === 0} 
                  className="px-4 py-2 bg-primary text-white font-bold rounded-none hover:bg-blue-800 disabled:opacity-50 transition-colors flex items-center gap-2"
                >
                  <span className="material-symbols-outlined text-[18px]">upload</span>
                  {isSaving ? 'Đang lưu...' : (editingIndex !== null ? 'Cập nhật' : 'Upload')}
                </button>
              </div>
            </div>
          </Modal>

        </div>
        
        <ConfirmModal
          isOpen={deleteIndex !== null}
          onClose={() => setDeleteIndex(null)}
          onConfirm={confirmDelete}
          title="Xác nhận xóa"
          message="Bạn có chắc chắn muốn xóa sơ đồ này? Thao tác này không thể hoàn tác."
          confirmText="Xóa sơ đồ"
          icon="delete"
        />
        {viewerItem && (
          <Modal
            isOpen={true}
            onClose={() => setViewerItem(null)}
            title={`Sơ đồ: ${viewerItem.name}`}
            size="full"
            defaultMaximized={true}
            icon="schema"
          >
            <div className="flex flex-col flex-1 h-full min-h-0">
              <FileViewerItem url={viewerItem.url} index={0} />
            </div>
          </Modal>
        )}
        <Toast show={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
};
