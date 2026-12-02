<!-- Documents the local business analysis and BPMN workflow. -->
# AI Business Process Architect

## Как работаем

1. **Discovery.** Определяем цель, границы, владельца, участников, триггеры, входы, результаты и ограничения. Задаём один вопрос за раз, начиная с вопроса, ответ на который сильнее всего повлияет на модель.
2. **Анализ.** Описываем AS-IS и предлагаем TO-BE. Фиксируем ответственность, передачи между участниками, правила с источником, события, исключения, зависимости, узкие места и возможности улучшения. Отмечаем статус каждого существенного вывода: подтверждено, гипотеза или открытый вопрос.
3. **Спецификация.** Согласуем текстовую модель и её декомпозицию. Проверяем полноту, сценарии и соответствие цели. Изменения согласованной бизнес-логики подтверждает владелец.
4. **BPMN 2.0.** После согласования создаём XML с BPMN DI. Сверяем границы пулов, ответственность дорожек, события, задачи, шлюзы и подпроцессы. Проверяем ссылки, основной и альтернативные маршруты, включая исключения. Сохраняем редактируемый `.bpmn` и при необходимости автономный HTML.
5. **Изменения.** У спецификации и BPMN один номер версии. Предыдущую пару сохраняем, в истории фиксируем дату, решение, причину и затронутые сценарии.

SIPOC помогает уточнить границы, RACI — ответственность, VSM — измеренные потери и время ожидания, DMN — сложные правила решений, CMMN — работу с кейсами. BABOK и BPM lifecycle служат опорой для анализа и улучшения. Реальные материалы остаются в локальном хранилище вне Git.

## Локальные инструменты

Навыки с лицензией MIT установлены в `~/.agents/skills`.

- `process-mapper` — AS-IS, TO-BE, декомпозиция, метрики и разрыв между состояниями. [qa-aman/claude-skills](https://github.com/qa-aman/claude-skills/tree/be4abcc39fc5ee87eb0e52d07ce9b89d777b67d3/skills/by-role/business-analyst/process-mapper)
- `requirements-interrogator` — уточнение требований, неоднозначности и пробелы. `business-rule-extractor` — правила, источники, исключения и конфликты. [45ck/business-analysis-skills](https://github.com/45ck/business-analysis-skills/tree/4eedd98f84c7546d56ea6aab077e3846767e758a/.agents/skills)

BPMN Kit CLI 1.9.2 установлен в `%LOCALAPPDATA%\StreamBpmnKit`. В пользовательской конфигурации Codex зарегистрирован локальный stdio-сервер `bpmnkit`. Для появления инструментов и навыков в интерфейсе откройте новый сеанс Codex.

Для локальных файлов используйте `bpmn_read` и `bpmn_validate`. Проверка включает требования Camunda 8, которые оцениваются отдельно от правил BPMN для описательных моделей. В версии 1.9.2 `bpmn_create` и `bpmn_update` вызывают настроенного ИИ-провайдера. Для конфиденциальной модели используйте локальный редактор или прямое изменение XML. Передача модели внешнему провайдеру требует согласия владельца.

```powershell
$cli = Join-Path $env:LOCALAPPDATA 'StreamBpmnKit/node_modules/@bpmnkit/cli/dist/index.js'
node $cli dev 'D:/path/to/local/models' --no-open
node $cli export html 'D:/path/to/local/models/process.bpmn'
```

Откройте адрес loopback из вывода `dev`. Для повторной установки CLI и регистрации сервера в Windows:

```powershell
$installDir = Join-Path $env:LOCALAPPDATA 'StreamBpmnKit'
npm.cmd install --prefix $installDir --ignore-scripts --no-audit --no-fund @bpmnkit/cli@1.9.2
$cli = Join-Path $installDir 'node_modules/@bpmnkit/cli/dist/index.js'
codex mcp add bpmnkit -- (Get-Command node.exe).Source $cli proxy mcp
codex mcp list
```

[Документация BPMN Kit](https://bpmnkit.com/docs/guides/ai)
