// Defines fictional sample orders and presentation presets for the isolated executor-app prototype.
globalThis.ExecutorDemo = {
  sections: [
    { id: 'inbox', title: 'Входящие', icon: '▤', hint: 'Заявки, которые можно принять' },
    { id: 'today', title: 'Сегодня', icon: '☀', hint: 'Моя работа на сегодня' },
    { id: 'scheduled', title: 'Запланировано', icon: '▦', hint: 'Отложено на день или время' },
    { id: 'waiting', title: 'Ожидание', icon: '◷', hint: 'Нужен ответ клиента' },
    { id: 'done', title: 'Выполнено', icon: '✓', hint: 'Результаты и история работы' },
  ],
  availability: ['5 мин', '10 мин', '15 мин', '30 мин', '1 час', '3 часа', 'После обеда', 'Вечером', 'Завтра'],
  projects: { by: '890.by', demo: 'Другой проект' },
  createFixtures(now) {
    const base = { project: 'by', mode: 'remote', state: 'inbox', urgent: false, elapsed: 0, runningSince: null,
      working: false, paused: false, availability: '', declined: false, reports: [], items: [], history: [], warranty: false,
      client: 'Контакт из примера', company: 'Учебная организация', description: 'Вымышленная заявка для проверки интерфейса.' };
    const order = (id, title, extra = {}) => ({ ...structuredClone(base), id, title, ...extra });
    return [
      order('Д-101', 'Настроить доступ к серверу', { state: 'today', working: true, runningSince: now - 24 * 60000,
        client: 'Тестовый контакт А', company: 'Демо-офис', urgent: true, reports: [{ text: 'Проверил подключение. Настраиваю права доступа.', at: now - 8 * 60000 }],
        items: [{ text: 'Проверить VPN', done: true }, { text: 'Настроить права', done: false }] }),
      order('Д-102', 'Не печатает сетевой принтер', { urgent: true, client: 'Тестовый контакт Б', company: 'Демо-мастерская' }),
      order('Д-103', 'Обновить рабочее место', { client: 'Тестовый контакт В', company: 'Учебный офис', availability: 'Могу через 30 мин' }),
      order('Д-104', 'Установить точку доступа', { mode: 'field', company: 'Демо-склад', description: 'Вымышленный адрес: Учебная улица, дом 1. Проверить покрытие сети.' }),
      order('Д-105', 'Проверить камеры на объекте', { mode: 'field', state: 'today', working: false, paused: true, company: 'Демо-объект' }),
      order('Д-106', 'Обновить программу учёта', { state: 'scheduled', scheduledAt: now + 86400000, company: 'Демо-бухгалтерия' }),
      order('Д-107', 'Восстановить доступ к почте', { state: 'waiting', waitingFor: 'Жду подтверждение входа от клиента', waitingAt: now - 7200000, company: 'Демо-магазин' }),
      order('Д-108', 'Подключить резервное копирование', { state: 'done', closedAt: now - 3600000, elapsed: 35 * 60000,
        reports: [{ text: 'Настроил копирование. Проверил восстановление тестового файла.', at: now - 3600000 }], company: 'Учебный центр' }),
    ];
  },
};
