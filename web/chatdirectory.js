// Places the contact/organization switch below chat filters, preserving search, expansion and contact navigation.
import { contactsNodes, contactRow } from './contactspanel.js';
import { organizationList } from './organizations.js';

const PAGE = 60;
const node = (tag, className, text) => {
  const item = document.createElement(tag);
  item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
};

export function chatDirectoryNodes(options) {
  const { state, people, conversations, counterparties, onOpen } = options;
  state.directoryMode ??= 'contacts';
  state.organizationOpen ??= new Set();
  state.organizationPages ??= new Map();
  const section = node('section', 'chat-directory');
  section.setAttribute('aria-label', 'Адресная книга чата');
  const tabs = node('div', 'directory-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Контакты или организации');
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
    tabs.replaceChildren(...[['contacts', 'Контакты'], ['organizations', 'Организации']].map(([id, title]) => {
      const button = node('button', 'directory-tab', title);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(state.directoryMode === id));
      button.onclick = () => { state.directoryMode = id; render(); };
      return button;
    }));
    body.replaceChildren(...(state.directoryMode === 'organizations' ? organizations() : contactsNodes(options)));
  }
  render();
  section.append(tabs, body);
  return [section];
}
