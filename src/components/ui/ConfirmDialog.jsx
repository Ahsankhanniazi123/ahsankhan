import Modal from './Modal';
import { AlertTriangle } from 'lucide-react';

export default function ConfirmDialog({ open, title = 'Are you sure?', message, confirmText = 'Confirm', danger = true, onConfirm, onCancel }) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <button className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm}>{confirmText}</button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <div className={`p-2 rounded-full ${danger ? 'bg-red-50 text-red-500' : 'bg-blue-50 text-blue-500'}`}>
          <AlertTriangle size={20} />
        </div>
        <p className="text-sm text-slate-600 pt-1.5">{message}</p>
      </div>
    </Modal>
  );
}
