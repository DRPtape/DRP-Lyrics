# DRP Lyrics

**Синхронные тексты для Spotify Desktop** · [English](#english)

![Большой плеер DRP Lyrics с подсветкой текста](https://raw.githubusercontent.com/DRPtape/DRP-Lyrics/main/preview.png)

Открой **Spicetify Marketplace → Расширения**, найди **DRP Lyrics** и нажми **Установить**. Подтверди перезагрузку интерфейса. Включи трек и нажми **DRP Lyrics** на панели воспроизведения.

- Следи за словами в боковой карточке, мини-окне или большом плеере. Нажми на строку, чтобы перейти к ней.
- Попробуй 13 оформлений, настрой цвета, движение текста, положение обложки и размер шрифта.
- Выбирай источники текста, загружай свои LRC и TTML, исправляй слова и подстраивай тайминг. Синхронизация по словам зависит от песни и источника.
- Если у трека только Canvas, в DRP останется обложка.

### Как обновить

Автор расширения теперь [DRPtape](https://github.com/DRPtape). Если в **Marketplace → Установленное** осталась карточка с прежним именем автора, удали её и установи **DRP Lyrics** от **DRPtape** из раздела **Расширения**. Это разовая смена адреса проекта.

Если DRP уже установлен вручную, один раз установи его из Marketplace и перезагрузи интерфейс. При загрузке новая версия заменит работающий экземпляр DRP в этом окне и использует сохранённые настройки того же профиля. Старый файл останется на диске. Если удалить версию Marketplace, ручная установка может снова стать активной.

Дальше открой **Редактор → Плеер → Обновления**. Если доступна новая версия, сохрани незавершённые правки и нажми **Обновить**. Spotify перезагрузит интерфейс. Иногда обновление ещё распространяется через CDN. В таком случае проверь версию позже.

### Данные и ограничения

Оформление и правки хранятся в текущем профиле. Для поиска текста включённые источники получают данные песни, например название и исполнителя. Порядок и выбор сервисов доступны в разделе «Источники». При проверке версии DRP запрашивает публичный manifest.json без данных песни. Поиск на YouTube открывается только по нажатию. Локальные видео остаются на устройстве.

Marketplace устанавливает расширение. Вспомогательная программа DRP Connect для отдельных источников и ключи API в поставку не входят. Воспроизведением управляет Spotify. DRP Lyrics — независимое расширение.

## English

Find **DRP Lyrics** under **Spicetify Marketplace → Extensions**, install it and reload Spotify. Start a track and click **DRP Lyrics** on the playback bar. Enjoy word highlighting when available, a compact sidebar, a pop-out window, 13 full-screen layouts, and local lyric editing. The settings UI is in Russian.

The publisher is now [DRPtape](https://github.com/DRPtape). If Marketplace still lists the previous publisher, remove the old entry and install **DRP Lyrics** by **DRPtape** once to switch to the current URL.

If you installed a previous version manually, install the Marketplace edition once. The newer version takes over the running DRP instance in the same profile. Your manual file stays on disk. Open **Редактор → Плеер → Обновления** to check for updates. Save edits before reloading. The CDN may need time to refresh.

Enabled lyric providers receive track metadata to look up lyrics. Preferences and edits stay in the current profile. Some providers require a separate desktop helper or credentials. Neither is bundled. The extension includes the Unbounded font under the SIL Open Font License, included in the script.
