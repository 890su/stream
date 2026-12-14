// Sending queued entries: media first, then the event; pure enough to test in node.
async function accepted(response) {
  if (response.status === 200 || response.status === 201) return response.json();
  const body = await response.json().catch(() => ({}));
  const error = new Error(body.error || `Ошибка отправки ${response.status}`);
  error.status = response.status;
  throw error;
}

export async function syncEntries(repository, token, request = fetch, onAccepted = async () => {}, timeoutMs) {
  if (!token) return false;
  let success = true;
  const headers = { Authorization: `Bearer ${token}` };
  const send = (url, init) => request(url, { ...init, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
  // Oldest first: a reply or a correction never reaches the server before its message.
  const entries = (await repository.list()).sort((a, b) => a.event.ts.localeCompare(b.event.ts));
  for (const entry of entries) {
    try {
      for (const file of entry.files) {
        const metadata = await accepted(await send(`/api/media/${file.id}`, {
          method: 'PUT', headers: { ...headers, 'Content-Type': file.blob.type }, body: file.blob,
        }));
        for (const reference of entry.event.payload.media ?? []) {
          if (reference.media_id === file.id) {
            reference.mime = metadata.mime;
            reference.size_bytes = metadata.size_bytes;
          }
        }
      }
      // Persist canonical media metadata before posting, including before a lost response.
      delete entry.error;
      await repository.save(entry);
      const saved = await accepted(await send('/api/events', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(entry.event),
      }));
      // A change of a task given to me went to its keeper (src/share/hub.ts): the device keeps its personal part and asks for the rest.
      if (saved.routed) {
        if (saved.event) await onAccepted(saved.event);
        await repository.onRouted?.();
      } else await onAccepted(saved);
      await repository.remove(entry.event.id);
    } catch (error) {
      // The task was taken back meanwhile: the change has nowhere to go (a comment's words stay with the writer, outbox.js).
      if (error.status === 410 && repository.onGone) {
        await repository.remove(entry.event.id);
        await repository.onGone(entry, error.message);
        continue;
      }
      // Another device may already have linked the chat. Never replay a rejected decision after a later split.
      if (error.status === 409 && entry.event.kind === 'contact_change' && entry.event.payload.data?.contact?.link && repository.onContactConflict) {
        await repository.remove(entry.event.id);
        repository.onContactConflict('Связь не изменена. ' + error.message);
        success = false;
        continue;
      }
      entry.error = error.status === 409
        ? 'Конфликт id. Запись сохранена на устройстве. Нужна проверка владельца'
        : error.status === 401 ? 'Токен не принят. Обновите его в настройках' : error.message;
      await repository.save(entry);
      success = false;
      if (!error.status || error.status === 401 || error.status >= 500) break;
    }
  }
  return success;
}
