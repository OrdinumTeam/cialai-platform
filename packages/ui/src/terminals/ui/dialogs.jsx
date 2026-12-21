// SPDX-License-Identifier: Apache-2.0
// Dialogos do estudio sobre o MUI retematizado: encerrar uma sessao com
// processo ativo, fechar uma aba com alteracoes, resolver um arquivo que
// mudou no disco e excluir um item do explorador.

import React, { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { modalPaperProps } from '../../components/ui.jsx';
import { getLocale, translate } from '../../shared/i18n.js';

// Folha reaproveitada pelos diálogos do estúdio e pelo menu de ações do
// celular: o mesmo MUI retematizado, com título, conteúdo e ações. A largura
// vem do tamanho pedido, não do ponto de quebra inteiro, e o corpo rola por
// dentro quando o conteúdo passa do teto de altura.
export function Sheet({ open, title, children, actions, onClose, size = 'xs' }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth={false} disableScrollLock PaperProps={modalPaperProps({ maxWidth: size })}>
      <DialogTitle sx={{ fontWeight: 600 }}>{title}</DialogTitle>
      <DialogContent>{typeof children === 'string' ? <Typography variant="body2">{children}</Typography> : children}</DialogContent>
      <DialogActions>{actions}</DialogActions>
    </Dialog>
  );
}

// Encerrar sessao: menciona o processo que esta rodando para a decisao ser
// contextual, e diferencia de reiniciar e de selecionar.
// Com `kind: 'terminal'`, o mesmo diálogo fecha uma aba de terminal: o texto
// diz o que roda nela e que a aba pode voltar pela pilha das fechadas.
export function CloseSessionDialog({ request, onCancel, onConfirm }) {
  const open = Boolean(request);
  const tab = request?.kind === 'terminal';
  const restarting = request?.kind === 'restart';
  const running = request?.running || null;
  const dirty = request?.dirtyTabs || 0;
  let message = translate('terminal.dialog.closeDescription');
  if (running) message = translate('terminal.dialog.closeRunning', { running });
  if (tab) message = translate(request.approval ? 'terminal.dialog.closeTabApproval' : 'terminal.dialog.closeTabRunning', { running: running || translate('terminal.session.processFallback') });
  if (restarting) message = translate(request.approval ? 'terminal.dialog.restartApproval' : 'terminal.dialog.restartRunning', { running: running || translate('terminal.session.processFallback') });
  if (dirty) message += ` ${translate(dirty === 1 ? 'terminal.dialog.oneDirty' : 'terminal.dialog.manyDirty', { count: dirty.toLocaleString(getLocale()) })}`;
  let title = translate(request?.name ? 'terminal.dialog.closeNamed' : 'terminal.dialog.closeSession', { name: request?.name });
  if (tab) title = translate('terminal.dialog.closeTabNamed', { name: request.name });
  if (restarting) title = translate('terminal.dialog.restartNamed', { name: request.name });
  const confirmLabel = restarting ? 'terminal.dialog.restart' : tab ? 'terminal.dialog.closeTab' : 'terminal.dialog.closeSession';
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          <Button variant="contained" color="error" onClick={onConfirm}>{translate(confirmLabel)}</Button>
        </>
      )}
    >
      {message}
    </Sheet>
  );
}

// Sessão nova numa pasta que já tem sessão: o terminal novo pode entrar como
// aba dela, e criar outra sessão continua possível.
export function OpenAsTabDialog({ request, onCancel, onCreate, onOpenAsTab }) {
  return (
    <Sheet
      open={Boolean(request)}
      title={translate('terminal.tabs.existingTitle', { name: request?.name || '' })}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          <Button onClick={onCreate}>{translate('terminal.tabs.createAnother')}</Button>
          <Button variant="contained" autoFocus onClick={onOpenAsTab}>{translate('terminal.tabs.openAsTab')}</Button>
        </>
      )}
    >
      {translate('terminal.tabs.existingDetail')}
    </Sheet>
  );
}

// Fechar aba com alteracoes: salvar, descartar ou cancelar.
export function UnsavedDialog({ request, onCancel, onDiscard, onSave }) {
  return (
    <Sheet
      open={Boolean(request)}
      title={translate('terminal.dialog.unsavedTitle')}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          <Button color="error" onClick={onDiscard}>{translate('terminal.dialog.discard')}</Button>
          <Button variant="contained" onClick={onSave}>{translate('terminal.common.save')}</Button>
        </>
      )}
    >
      {request ? translate('terminal.dialog.unsavedDescription', { name: request.name }) : ''}
    </Sheet>
  );
}

// O arquivo mudou no disco enquanto era editado.
export function ConflictDialog({ request, onCancel, onReload, onOverwrite }) {
  const deleted = request?.conflict === 'deleted';
  return (
    <Sheet
      open={Boolean(request)}
      title={translate(deleted ? 'terminal.dialog.deletedTitle' : 'terminal.dialog.changedTitle')}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          {!deleted ? <Button color="error" onClick={onReload}>{translate('terminal.editor.reloadDisk')}</Button> : null}
          <Button variant="contained" onClick={onOverwrite}>{translate(deleted ? 'terminal.editor.saveAgain' : 'terminal.editor.overwrite')}</Button>
        </>
      )}
    >
      {deleted
        ? translate('terminal.dialog.deletedDescription', { name: request?.name || translate('terminal.dialog.fileFallback') })
        : translate('terminal.dialog.changedDescription', { name: request?.name || translate('terminal.dialog.fileFallback') })}
    </Sheet>
  );
}

export function DeleteDialog({ request, onCancel, onConfirm }) {
  const many = request?.kind === 'many';
  const isDir = request?.kind === 'dir';
  const title = many ? 'terminal.dialog.trashManyTitle' : isDir ? 'terminal.dialog.trashFolderTitle' : 'terminal.dialog.trashFileTitle';
  const description = many ? 'terminal.dialog.trashManyDescription' : isDir ? 'terminal.dialog.trashFolderDescription' : 'terminal.dialog.trashFileDescription';
  return (
    <Sheet
      open={Boolean(request)}
      title={translate(title)}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          <Button variant="contained" color="error" onClick={onConfirm}>{translate('terminal.dialog.moveTrash')}</Button>
        </>
      )}
    >
      {request ? translate(description, many ? { count: request.count } : { name: request.name }) : ''}
    </Sheet>
  );
}

// Nome de sessao, novo arquivo ou nova pasta.
export function NameDialog({ request, onCancel, onConfirm }) {
  const [value, setValue] = useState('');
  const inputRef = useRef(null);
  useEffect(() => {
    if (!request) return undefined;
    setValue(request.initial || '');
    const timer = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 60);
    return () => clearTimeout(timer);
  }, [request]);
  const submit = () => {
    const next = value.trim();
    if (request?.required && !next) return;
    onConfirm(next);
  };
  return (
    <Sheet
      open={Boolean(request)}
      title={request?.title || translate('terminal.common.name')}
      onClose={onCancel}
      actions={(
        <>
          <Button onClick={onCancel}>{translate('terminal.common.cancel')}</Button>
          <Button variant="contained" onClick={submit} disabled={Boolean(request?.required) && !value.trim()}>{request?.confirmLabel || translate('terminal.common.save')}</Button>
        </>
      )}
    >
      <div className="field field--full">
        {request?.description ? <div className="terminais-dialog__hint">{request.description}</div> : null}
        <input
          ref={inputRef}
          className="field__control"
          value={value}
          placeholder={request?.placeholder || ''}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          aria-label={request?.title || translate('terminal.common.name')}
        />
      </div>
    </Sheet>
  );
}
