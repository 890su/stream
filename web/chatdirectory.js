// Live conversation rows and the separate contact and organization tabs below chat filters.
import { contactsNodes, contactRow } from './contactspanel.js';
import { organizationList } from './organizations.js';
import { filterConversations } from './convfilter.js';
import { searchConversations } from './favourites.js';
import { snippet } from './projection.js';
import { channelBadge, channelInfo } from './channels.js';
import { tileFacts } from './convlist.js';
import { icon } from './icons.js';

const PAGE = 60;
const node = (tag, className, text) => {
  const item = document.createElement(tag);
  item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
};

export function sidebarChats(conversations, group = 'all', tags = [], query = '') {
  const rows = filterConversations(conversations.filter((item) =>
    item.views.some((view) => tags.every((tag) => view.tags.includes(tag)))), group);
  if (!query.trim()) return rows;
  const matches = new Set(searchConversations(rows, query).map((item) => item.key));
  return rows.filter((item) => matches.has(item.key));
}

// A row like the queue's tile (owner, 2026-12-15): on the right the time, the unread badge with the wait under it, or
// the bell — to put it off or to the archive (`onRemind`, the long press's tiles).
function chatRows({ state, readChats, onConversation, onRemind }) {
  const search = node('input', 'view-search contacts-search chat-search');
  search.type = 'search';
  search.placeholder = 'Найти чат';
  search.setAttribute('aria-label', search.placeholder);
  search.value = state.chatQuery ?? '';
  const list = node('div', 'sidebar-chats');
  const draw = () => {
    const { conversations, group, tags, current } = readChats();
    const items = sidebarChats(conversations, group, tags, search.value);
    const limit = state.chatShown ?? PAGE;
    const rows = items.slice(0, limit).map((item) => {
      const selected = current === item.key || item.parts?.some((part) => part.key === current);
      const count = item.queue?.unread ?? 0;
      const facts = tileFacts(item);
      const row = node('div', 'drawer-contact sidebar-chat' + (count ? ' unread' : '') + (selected ? ' on' : ''));
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      row.dataset.chatKey = item.key;
      if (selected) row.setAttribute('aria-current', 'true');
      const last = item.views.at(-1);
      const main = node('span', 'sidebar-chat-main');
      const head = node('span', 'sidebar-chat-head');
      head.append(channelBadge(channelInfo(last.event), undefined, 17), node('span', 'drawer-title', item.title));
      main.append(head, node('span', 'drawer-preview', snippet(last)));
      const side = node('span', 'sidebar-chat-side');
      side.append(node('span', 'sidebar-time', facts.when));
      if (count) {
        const badge = node('span', 'sidebar-unread', count > 99 ? '99+' : String(count));
        badge.setAttribute('aria-label', 'Непрочитанных: ' + count);
        side.append(badge);
        if (facts.wait) {
          const wait = node('span', 'sidebar-wait' + (facts.hot ? ' hot' : ''));
          wait.setAttribute('aria-label', 'Ждёт ' + facts.wait);
          wait.append(icon('hourglass', 'sidebar-wait-icon'), facts.wait);
          side.append(wait);
        }
      } else if (onRemind) {
        const remind = node('button', 'sidebar-remind');
        remind.type = 'button';
        remind.title = 'Напомнить · в архив';
        remind.setAttribute('aria-label', 'Напомнить или в архив');
        remind.append(icon('bell', 'sidebar-remind-icon'));
        remind.onclick = (event) => { event.stopPropagation(); onRemind(row, item); };
        remind.onkeydown = (event) => event.stopPropagation();
        side.append(remind);
      }
      row.append(main, side);
      row.onclick = (event) => { if (!event.target.closest?.('.conv-choices')) onConversation(selected ? current : item.key); };
      row.onkeydown = (event) => { if (event.key === 'Enter' && event.target === row) onConversation(selected ? current : item.key); };
      return row;
    });
    if (!rows.length) rows.push(node('p', 'drawer-empty', search.value ? 'Чаты не найдены' : 'В этой группе нет чатов'));
    if (items.length > limit) {
      const more = node('button', 'link-button contacts-more', 'Ещё чаты · ' + (items.length - limit));
      more.type = 'button';
      more.onclick = () => { state.chatShown = limit + PAGE; draw(); };
      rows.push(more);
    }
    list.replaceChildren(...rows);
  };
  search.oninput = () => { state.chatQuery = search.value; state.chatShown = PAGE; draw(); };
  list.refresh = draw;
  draw();
  return [search, list];
}

export function chatDirectoryNodes(options) {
  const { state, people, conversations, counterparties, onOpen } = options;
  state.directoryMode ??= 'chats';
  state.organizationOpen ??= new Set();
  state.organizationPages ??= new Map();
  const section = node('section', 'chat-directory');
  section.setAttribute('aria-label', 'Беседы и адресная книга');
  const tabs = node('div', 'directory-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Чаты, контакты или организации');
  const body = node('div', 'directory-body');

  function organizations() {
    const search = node('input', 'view-search contacts-search');
    search.type = 'search';
    search.placeholder = 'Организация или контакт';
    search.setAttribute('aria-label', 'Найти организацию или контакт');
    search.value = state.organizationQuery ?? '';
    const list = node('div', 'organization-list');
    const draw = () => {
      const groups = organizationList(people, conversations, counterparties, search.value);
      const shown = state.organizationShown ?? PAGE;
      const nodes = groups.slice(0, shown).map((group) => {
        const box = node('details', 'drawer-disclosure organization-group');
        box.dataset.organization = group.id;
        box.open = state.organizationOpen.has(group.id) || Boolean(search.value.trim());
        const summary = node('summary', 'drawer-summary organization-summary');
        summary.append(node('span', 'drawer-title', group.title), node('span', 'drawer-count', String(group.contacts.length)));
        const children = node('div', 'organization-contacts');
        const drawContacts = () => {
          const count = state.organizationPages.get(group.id) ?? PAGE;
          children.replaceChildren(...group.contacts.slice(0, count).map((contact) => contactRow(contact, onOpen)));
          if (!group.contacts.length) children.append(node('p', 'drawer-empty', 'Контактов пока нет'));
          if (group.contacts.length > count) {
            const more = node('button', 'link-button contacts-more', `Ещё ${group.contacts.length - count}`);
            more.type = 'button';
            more.onclick = () => { state.organizationPages.set(group.id, count + PAGE); drawContacts(); };
            children.append(more);
          }
        };
        if (box.open) drawContacts();
        box.addEventListener('toggle', () => {
          if (box.open) { state.organizationOpen.add(group.id); drawContacts(); }
          else { state.organizationOpen.delete(group.id); children.replaceChildren(); }
        });
        box.append(summary, children);
        return box;
      });
      if (!groups.length) nodes.push(node('p', 'drawer-empty', 'Организаций не найдено'));
      if (groups.length > shown) {
        const more = node('button', 'link-button contacts-more', `Ещё организаций · ${groups.length - shown}`);
        more.type = 'button';
        more.onclick = () => { state.organizationShown = shown + PAGE; draw(); };
        nodes.push(more);
      }
      list.replaceChildren(...nodes);
    };
    search.oninput = () => { state.organizationQuery = search.value; state.organizationShown = PAGE; draw(); };
    draw();
    return [search, list];
  }

  function render() {
    tabs.replaceChildren(...[['chats', 'Чаты'], ['contacts', 'Контакты'], ['organizations', 'Организации']].map(([id, title]) => {
      const button = node('button', 'directory-tab', title);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(state.directoryMode === id));
      button.onclick = () => { state.directoryMode = id; render(); };
      return button;
    }));
    body.replaceChildren(...(state.directoryMode === 'organizations' ? organizations()
      : state.directoryMode === 'chats' ? chatRows(options) : contactsNodes(options)));
  }
  render();
  section.append(tabs, body);
  return [section];
}
