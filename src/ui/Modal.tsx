import type { ReactNode } from 'react';

export function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog(props: {
  title: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={props.title}>
      <p className="muted">{props.text}</p>
      <div className="row">
        <button className="danger" onClick={props.onConfirm}>
          {props.confirmLabel}
        </button>
        <button onClick={props.onCancel}>Cancel</button>
      </div>
    </Modal>
  );
}
