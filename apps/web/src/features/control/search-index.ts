import { ALL_TABS, sectionEyebrow, sectionHref, tabLabel } from "./nav";
import { diagnosticsPartHref, profileAnchorHref, type ControlSection, type DiagnosticsPart, type DiagnosticsTab } from "../../router";
// Plain module-level data, not a component — see nav.ts's note on the same pattern.
import i18n from "../../i18n";

// What the control-panel search can find. Two kinds of entry:
//
//   * one per tab, generated from CONTROL_GROUPS — so every page is reachable
//     by its own name without anyone maintaining a second list;
//   * named settings that live *inside* a page (SMTP host, lockout threshold,
//     thumbnail path…). These are the reason search exists: they used to be
//     three levels down with no way to find them but to remember where they were.
//
// `keywords` carries the words someone would actually type — the old name of a
// thing, the acronym, the unit — not a restatement of the title. They are plain,
// UNTRANSLATED match tokens (never shown on screen) rather than i18next keys:
// each entry below is a fixed English list PLUS a fixed Russian list, concatenated
// once here, so typing either language finds the setting regardless of which
// language the UI is currently displayed in.
//
// `title`/`breadcrumb`/`href`, unlike `keywords`, DO reach the screen and must
// stay in the active language — they're built by getControlSearchEntries() below
// rather than frozen at module load, so a language switch is picked up instead
// of freezing whatever was active at import time (see docs/i18n-plan.md's
// namespace-key typing pitfall about module-level lookups needing to be
// functions, not consts, to stay reactive).

export interface ControlSearchEntry {
  /** Stable id, so React keys survive re-filtering. */
  id: string;
  title: string;
  /** Shown under the title: "Settings › Email". */
  breadcrumb: string;
  href: string;
  keywords: string;
}

// Extra search terms for the tab pages themselves — English, then the Russian
// equivalent of the same words, concatenated.
const TAB_KEYWORDS: Partial<Record<ControlSection, string>> = {
  dashboard: "system health cpu memory uptime version node disk free space database sqlite wal size last backup status " +
    "система здоровье состояние процессор память время работы версия диск свободное место база данных размер последняя резервная копия",
  activity: "activity trends charts graphs uploads downloads deletes played read viewed in progress content playback reading " +
    "активность тренды графики диаграммы загрузки скачивания удаления прослушано прочитано просмотрено в процессе воспроизведение чтение",
  libraryStats: "statistics stats numbers counts totals audiobook ebook gallery photos videos top authors narrators formats storage on disk biggest library " +
    "статистика цифры количество всего аудиокнига электронная книга галерея фото видео топ авторы чтецы форматы размер на диске",
  logs: "activity audit trail events sign-in history retention prune clear source apps containers games video server log docker logs lines tail output refused gateway rejected errors " +
    "активность аудит журнал события история входов хранение очистка удалить",

  diagnostics: "diagnostics report bug report issue github support troubleshoot copy download versions gpu ffmpeg containers failures privacy redact hide names paths " +
    "health check status problem broken not working wrong slow help logging log level debug verbose detailed trace " +
    "диагностика отчёт сообщение об ошибке баг поддержка неполадки скопировать скачать версии видеокарта контейнеры сбои конфиденциальность скрыть имена пути " +
    "состояние проверка проблема сломалось не работает медленно помощь журнал уровень журнала отладка подробно",

  libraries: "add library scan sources folders paths extensions uploads access members wizard rescan manage status " +
    "добавить библиотеку сканирование источники папки пути расширения загрузки доступ участники мастер пересканировать управлять состояние",
  applications: "applications apps workspace gallery videos ebooks audiobooks stories games shared organization organize " +
    "приложения рабочее пространство галерея видео электронные книги аудиокниги истории игры общее упорядочивание",
  gallerySetup: "setup gallery photos libraries face engine faces turn on off menu storage access organize organise tags duplicates missing cleanup features phone backup offline maps place names " +
    "настройка галерея фото библиотеки распознавание лиц включить выключить меню хранилище доступ упорядочить теги дубликаты пропавшие очистка возможности карты названия мест",
  videosSetup: "setup videos films shows libraries video engine connection turn on off menu storage access organize genres watching now live sessions posters tmdb intros credits quality copies gpu " +
    "настройка видео фильмы сериалы библиотеки видеодвижок подключение включить выключить меню хранилище доступ жанры смотрят сейчас сеансы постеры заставки титры качество копии видеокарта",
  familyTreeSetup: "setup family tree turn on off menu import export gedcom people couples photos places sources " +
    "настройка семейное древо включить выключить меню импорт экспорт люди пары фото места источники",
  ebooksSetup: "setup ebooks books libraries turn on off menu access organize organise categories tags re-match formats authors " +
    "настройка электронные книги библиотеки включить выключить меню доступ упорядочить категории теги пересопоставить форматы авторы",
  documentCorrespondents: "document correspondents who from sender bank clinic office rename merge spelling remove organize documents",
  documentCategories: "document categories kinds of paper taxes medical insurance house car add rename reorder delete organize " +
    "категории документов виды бумаг налоги медицина страховка дом машина добавить переименовать порядок удалить",
  documentSettings: "documents settings scanner drop folder to file tray who files filers sort sorts scans consume inbox papers waiting " +
    "документы настройки сканер папка разобрать лоток кто разбирает входящие бумаги",
  documentsSetup: "setup documents papers pdf scans passport tax receipts libraries turn on off menu access home network only private sharing opened log " +
    "настройка документы бумаги сканы паспорт налоги чеки библиотеки включить выключить меню доступ только домашняя сеть журнал открытий",
  audiobooksSetup: "setup audiobooks books libraries turn on off menu access organize organise categories tags re-match narrators listening time " +
    "настройка аудиокниги библиотеки включить выключить меню доступ упорядочить категории теги пересопоставить чтецы время прослушивания",
  storiesSetup: "setup stories turn on off menu drafts recipes collections narration recordings road routes " +
    "настройка истории включить выключить меню черновики рецепты подборки озвучка записи маршруты",
  gamesSetup: "setup games container pairing connection turn on off menu guest links access requests today version " +
    "настройка игры контейнер связать подключение включить выключить меню гостевые ссылки доступ запросы сегодня версия",
  storage: "thumbnails cache path library locations containers approved folders disk location free space recycle bin trash folder " +
    "миниатюры кэш путь места библиотек контейнеры разрешённые папки диск расположение свободное место корзина папка",
  storageContents: "app storage contents what is in it size on disk parts app files recordings voice notes music movies family tree orphans orphaned files delete other files move folder " +
    "содержимое хранилища приложения размер на диске комнаты файлы приложения записи голосовые заметки музыка фильмы семейное древо сироты осиротевшие файлы удалить другие файлы перенести папку",
  categories: "book categories genres genre keywords mapping icons images taxonomy books documents " +
    "жанры жанр ключевые слова сопоставление значки изображения таксономия",
  tags: "labels rename merge taxonomy used in documents gallery ebooks audiobooks stories " +
    "метки переименовать объединить таксономия",
  genres: "video film movie show series genres genre keywords mapping merge hide unsorted tmdb nfo " +
    "видео фильм кино сериал жанры жанр ключевые слова сопоставление объединить скрыть неразобранные",

  securityMembers: "security members user management security policies people access protection directory sections " +
    "пользователи участники безопасность политики",
  users: "accounts people roles admin member password reset disable remove remote device link window allow outside away travel add person invite create user personal library pause turn on " +
    "аккаунты люди роли администратор участник пароль сброс отключить удалить удалённо привязка устройства окно разрешить снаружи вдали путешествие добавить человека пригласить личная библиотека приостановить включить",
  groups: "shared access group membership permissions " +
    "общий доступ группа членство разрешения",
  invites: "invite signup sign-up registration link token new account " +
    "приглашение регистрация ссылка токен новый аккаунт",

  security: "posture summary proxy hops addresses trust client ip mode overview " +
    "состояние сводка прокси хопы адреса доверие клиент ip режим обзор",
  signIns: "sign-ins sign-in details login logins analytics drill down dive connection ip address country city user person failed attempts blocked scanner probes guessed names sessions devices displays phones tablets computers signed in until expires registered revoke sign out logout tokens linked tv display " +
    "вход входы подробности аналитика адрес ip страна город пользователь человек неудачные попытки заблокирован сканер зондирование предполагаемые имена сессии устройства экраны телефоны планшеты компьютеры истекает зарегистрирован отозвать выйти выход токены привязанный тв дисплей",
  alerts: "alerts needs attention notifications warnings critical attack blocked locked account new admin two-factor mfa off device linked folder missing scan failed backup failed old disk full space container down dismiss " +
    "оповещения требует внимания уведомления предупреждения критично атака заблокирован заблокирована учётная запись новый администратор двухфакторная выключена устройство привязано папка не найдена сканирование ошибка резервная копия старая диск заполнен место контейнер не отвечает скрыть",
  signInLocations: "map countries towns cities where sign-ins came from geoip home location locations " +
    "карта страны города откуда входили домашнее расположение местоположения",
  securityPolicies:
    "lockout brute force threshold attempts password minimum length complexity sign-in alerts email abuseipdb reputation abuse score threat intelligence read only readonly delete trusted network protect deletions " +
    "блокировка перебор порог попытки пароль минимальная длина сложность оповещения о входе почта репутация угрозы только чтение удаление доверенная сеть защита удалений",
  securityTrusted: "cidr subnet allowlist lan home network exempt whitelist " +
    "подсеть белый список локальная сеть домашняя сеть исключение",
  phoneSync: "backup health user health successful transfer состояние копирования успешная передача device sync phone sync phone backups backup photosync foldersync webdav dav mobile android iphone tablet vpn wireguard tailscale unifi network cidr range refused stale no contact last contact full limit phones members personal libraries " +
    "синхронизация устройств синхронизация телефонов резервная копия телефона фото сеть подсеть диапазон впн отказ нет связи последняя связь заполнена предел телефоны участники личные библиотеки",
  securityBlocked:
    "banned ip block unblock auto-block ban permanent never expires forever make permanent reputation abuseipdb abuse score check " +
    "заблокированный ip блокировка разблокировать автоблокировка бан навсегда никогда не истекает сделать постоянным репутация проверка",

  tasks: "jobs job scan progress worker queue running queued failed history cancel background work next scheduled " +
    "задания задача задачи сканирование прогресс очередь выполняется история отменить фоновая работа",
  backup: "restore zip archive download snapshot schedule retention export full minimal quick database copy sqlite " +
    "восстановить архив скачать снимок расписание хранение экспорт резервная копия полная минимальная быстрая копия базы",
  scheduledJobs: "cron schedule nightly automatic recurring timer scan video libraries rescan new films episodes tidy video app cleanup kept video retention " +
    "расписание ночное автоматическое повторяющееся таймер задания сканировать видеотеки пересканировать новые фильмы серии навести порядок видеоприложение очистка хранимое видео",
  recycleBin: "trash deleted restore purge retention undelete how long keep days cleanup expiry location folder path custom bin " +
    "корзина удалено восстановить очистить хранение сколько дней очистка истечение расположение папка путь",
  quotes: "quotes quote of the day import pack json wikiquote widget home card sayings " +
    "categories delete import undo bulk famous family",
  videoStreaming: "video streaming faststart moov slow to start buffering optimise videos for streaming mp4 index rewrite remux playback delay starts slowly phone mobile stream failed cannot be optimised camera track",
  recognition: "recognition face recognition faces people grouping strength regroup merge people check health split same person face engine isputnik.faces " +
    "search by content what a photo shows scene smart search find photos hockey objects describe photos image search ai model nightly schedule rescan delete search data " +
    "распознавание лиц лица люди группировка сила объединить проверка людей модуль распознавания " +
    "поиск по содержимому что на фото умный поиск найти фотографии по описанию описание фото расписание",
  missingPhotos: "gallery missing gone offline broken files photos videos " +
    "галерея пропавшие исчезли недоступно повреждённые файлы фото видео утерянные",
  // Short labels now that they are views of Duplicates, so the words someone would
  // actually type have to be here — "duplicate photos" is no longer in the title.
  duplicateCleanup: "duplicate cleanup job wizard clean up duplicates saved job resume come back later owner one at a time keep clean folder rules review delete copies reclaim space scan libraries duplicate photos duplicate folders copies identical phash near-identical free space imported twice same folder twice keep photos in preferred folder already stored elsewhere contained copied into itself overlapping shared some photos partial copy " +
    "дубликаты очистка задание мастер продолжить позже владелец по одному правила папок проверка удалить копии освободить место сканирование библиотеки дубликаты фото дубликаты папок одинаковые почти одинаковые свободное место импортировано дважды",

  appearance: "theme default look colours colors dark light branding sections menu hide show " +
    "тема по умолчанию вид цвета тёмная светлая брендинг разделы меню скрыть показать",
  email: "smtp mail relay server port tls starttls password sender from test " +
    "почта сервер порт пароль отправитель тест письмо",
  alertSettings: "alerts settings daily summary digest email each day time new release update version github mute turn off which alerts raise " +
    "оповещения настройки ежедневная сводка письмо время новая версия обновление выключить какие оповещения",
  notifications: "notify email alerts members shared with me sharing switch on off opt in document reminders expiring expired valid until " +
    "уведомления почта оповещения участники поделились со мной включить выключить",
  mapSetup: "gallery settings photo inbox reviewers scanning maps " +
    "настройки галереи входящие фото разбор сканирование карты",
  maps: "maps map settings caching offline privacy openfreemap tiles basemap set up turn on off limit named places geonames villages sign-in locations geoip road routes openrouteservice " +
    "карты настройки карт кэширование карт офлайн конфиденциальность тайлы подложка настроить включить выключить названия мест сёла расположение входов маршруты по дорогам",
  photoSharing: "photo sharing photos of people who sees whom faces person shared with members groups branch review overview all " +
    "фото людей кто видит кого лица человек поделиться участники группы ветка проверка обзор все",
  appsAccess: "apps containers access who may use members managers deny everyone groups network rules trusted home network anywhere outside internet lan restrict games " +
    "приложения контейнеры доступ кто может участники менеджеры запретить все группы сеть правила доверенные домашняя сеть откуда снаружи интернет ограничить игры",
  appsSetup: "apps containers setup pair pairing secret gateway secret generate rotate replace forget template unraid connect test connection games " +
    "приложения контейнеры настройка связать связка секрет шлюз создать заменить забыть шаблон подключить проверить соединение игры",
  videoDownloads: "video downloads offline copies prepare queue jobs at once night quiet kept films keep ready phone tablet speed away from home " +
    "видео загрузки офлайн копии подготовка очередь ночью сохранённые фильмы держать наготове телефон планшет скорость вне дома",
  videoSettings: "video streaming engine settings films movies series transcode transcoding remux convert memory viewers tmdb themoviedb posters metadata api key " +
    "видео движок настройки фильмы сериалы перекодирование преобразование память зрители постеры метаданные ключ",
  about: "version credits licences licenses changelog release notes what's new " +
    "версия авторы лицензии список изменений заметки о выпуске что нового"
};

// Every setting entry's title, as the `control:search.settings.*` key suffix
// that names it — a literal union so the template-literal t() call below
// type-checks (docs/i18n-plan.md's namespace-key typing pitfall #4).
type SettingKey =
  | "documentOcrConnection" | "documentEncryption" | "documentSensitive" | "documentOffline" | "gallerySensitive" | "logRetention" | "systemData" | "appStorage" | "thumbnailStorage" | "backupFolder" | "libraryContainers" | "personalLibraries" | "scanSources" | "backSides"
  | "libraryAccessMembers" | "accountLockout" | "ipAutoBlock" | "passwordPolicy"
  | "newSignInAlerts" | "twoFactorSignIn" | "linkingDevices" | "ipReputation"
  | "deletionProtection" | "backupDownload" | "addTrustedNetwork" | "phoneSyncNetworks" | "scheduledBackups" | "containerBackups" | "defaultTheme"
  | "smtpServer" | "sendTestEmail" | "twoFactorAlertsDelivery"
  | "shareNotifications" | "recordingsLibrary" | "recipeImport" | "mapRouting" | "inboxScanning"
  | "houseLibrary" | "photoInboxSetup" | "mapCaching" | "namedPlaces" | "locationDatabase" | "gamesIntegration" | "gamesEvents" | "gamesLog" | "gamesGuestLinks" | "videoConversion" | "videoStorage" | "videoCopies" | "videoKeptFilms" | "videoKeepReady" | "videoJobs" | "videoMetadata" | "videoDetection" | "videoHardwareTest" | "sections"
  | "liveSessions" | "loggingLevel" | "checkFolders" | "verifyBackup" | "speedToDevice" | "videoHardwareAcceleration" | "savedReports";

// Settings that live inside a page. `section` is where they are; search takes
// you to that tab. `anchor` is the id of the card the setting sits in, where the
// page has more than one, so the hit scrolls to it (useAnchorScroll) rather than
// leaving you at the top of a long page to find it again.
// `page`: the setting is on one part's Diagnostics page (diagnosticsPartHref), not the section's own; `tab` the tab of it.
const SETTING_ENTRIES: { titleKey: SettingKey; section: ControlSection; keywords: string; anchor?: string; page?: DiagnosticsPart; tab?: DiagnosticsTab }[] = [
  { titleKey: "documentOcrConnection", section: "documentSettings", anchor: "document-ocr-connection", keywords: "documents OCR engine connection HTTP HTTPS TLS trusted network text reading распознавание текст документов движок соединение доверенная сеть" },
  { titleKey: "documentEncryption", section: "documentSettings", anchor: "document-encryption", keywords: "document encryption encrypt passphrase password recovery key lock unlock locked documents remember on this server restart secure vault шифрование документов зашифровать парольная фраза пароль ключ восстановления заблокировать разблокировать запомнить на сервере перезапуск" },
  { titleKey: "documentOffline", section: "documentsSetup", keywords: "offline keep documents on phone device travel trip passport visa no network pin sealed копия офлайн сохранить документы на телефоне устройстве поездка путешествие паспорт виза без сети pin запечатать" },
  { titleKey: "documentSensitive", section: "documentsSetup", keywords: "sensitive papers documents passport identity bank card account iban tax social security medical passwords notice warn detector move to encrypted library not sensitive важные документы паспорт банковская карта реквизиты счёт инн снилс медицинский пароли заметить предупредить перенести в зашифрованную библиотеку не важное phrases keywords name a paper w-2 w2 1099 tax return birth certificate driver license фразы ключевые слова свидетельство о рождении водительское удостоверение декларация" },
  { titleKey: "gallerySensitive", section: "gallerySetup", keywords: "sensitive photos of papers passport identity bank card account medical passwords notice warn send to documents not sensitive photos gallery фото важных документов паспорт банковская карта реквизиты медицинский пароли заметить отправить в документы не важное галерея" },
  { titleKey: "liveSessions", section: "diagnostics", page: "video", tab: "sessions", keywords: "now playing live sessions watching streaming who is watching streams activity plex dashboard transcode direct play bandwidth viewers tv phone resolution codec hdr gpu decode encode subtitles burn in сейчас смотрят сеансы просмотр трансляция кто смотрит прямо сейчас перекодирование зрители телевизор телефон разрешение кодек видеокарта субтитры" },
  { titleKey: "loggingLevel", section: "diagnostics", keywords: "logging log level debug verbose detailed everything trace more logs for a while back to normal журнал уровень отладка подробный всё больше записей на время вернуть обычный" },
  { titleKey: "checkFolders", section: "diagnostics", page: "home", anchor: "libraries", keywords: "check folders library folder reachable sleeping disk wake slow read speed nas share mount проверить папки папка библиотеки доступна спящий диск медленно скорость чтения" },
  { titleKey: "verifyBackup", section: "diagnostics", page: "home", anchor: "backups", keywords: "verify backup check backup intact damaged corrupt restore test zip database integrity проверить резервную копию цела повреждена восстановление целостность базы" },
  { titleKey: "speedToDevice", section: "diagnostics", page: "home", anchor: "speed", keywords: "speed test connection network bandwidth download mbps slow phone tv away from home wifi скорость тест соединение сеть пропускная способность загрузка медленно телефон телевизор" },
  { titleKey: "videoHardwareAcceleration", section: "diagnostics", page: "video", anchor: "hardware", keywords: "hardware acceleration gpu quick sync vaapi nvidia amd intel decode encode tone map hdr transcoding аппаратное ускорение видеокарта декодирование кодирование hdr перекодирование" },
  { titleKey: "savedReports", section: "diagnostics", anchor: "saved-reports", keywords: "saved reports save report keep compare before after fix history old reports view delete сохранённые отчёты сохранить отчёт сравнить до после исправления история открыть удалить" },
  { titleKey: "logRetention", section: "logs", keywords: "keep days delete old activity prune хранение дней удалить старые записи журнала" },
  { titleKey: "systemData", section: "storage", anchor: "system-data", keywords: "system data required folder config database metadata disk space free move системные данные обязательная папка база данных метаданные место на диске перенос" },
  { titleKey: "appStorage", section: "storage", anchor: "app-storage", keywords: "app storage switch on off enable one folder system data custom folder photo inbox app files made in the app renders music map data move in disk space хранилище приложения включить выключить одна папка системные данные своя папка входящие файлы приложения рендеры музыка данные карт перенести место на диске" },
  { titleKey: "thumbnailStorage", section: "storage", anchor: "system-data", keywords: "thumbnails cache folder path move own folder system data миниатюры кэш папка путь отдельная папка системные данные" },
  { titleKey: "backupFolder", section: "storage", anchor: "system-data", keywords: "backups backup folder path another disk same disk move резервные копии папка путь другой диск тот же диск перенос" },
  { titleKey: "libraryContainers", section: "storage", anchor: "storage-containers", keywords: "library locations containers approved allowed root folders mount free space места библиотек контейнеры разрешённые корневые папки свободное место" },
  { titleKey: "personalLibraries", section: "phoneSync", anchor: "personal-libraries", keywords: "personal library private my library own photos phone backup photo sync size limit quota adopt orphaned hand over phones devices total disk space face recognition faces people owners allow личная библиотека личные фото моя библиотека резервная копия телефона лимит размера кто может передать сироты телефоны устройства всего место на диске распознавание лиц лица люди владельцы разрешить" },
  { titleKey: "scanSources", section: "libraries", keywords: "folder path watch include exclude extensions папка путь включить исключить расширения" },
  { titleKey: "backSides", section: "libraries", keywords: "back side two-sided print scanned both sides flip epson fastfoto _b _back pattern pairing verso оборот обратная сторона двусторонний отпечаток перевернуть эпсон правило" },
  { titleKey: "libraryAccessMembers", section: "libraries", keywords: "who can see private share group user кто видит приватная поделиться группа доступ" },
  { titleKey: "accountLockout", section: "securityPolicies", anchor: "lockout", keywords: "failed attempts lock minutes brute force блокировка неудачные попытки минуты перебор" },
  { titleKey: "ipAutoBlock", section: "securityPolicies", anchor: "lockout", keywords: "automatic ban failed window minutes автоблокировка бан окно минуты" },
  { titleKey: "passwordPolicy", section: "securityPolicies", anchor: "password-policy", keywords: "minimum length complexity require strong пароль минимальная длина сложность" },
  { titleKey: "newSignInAlerts", section: "securityPolicies", anchor: "sign-in-alerts", keywords: "email notify unknown network login оповещение почта неизвестная сеть вход" },
  {
    titleKey: "twoFactorSignIn",
    section: "securityPolicies",
    anchor: "two-factor",
    keywords: "mfa 2fa require second factor outside trusted network force totp email code fallback remote двухфакторная проверка вторая ступень код почта резервный"
  },
  {
    titleKey: "linkingDevices",
    section: "securityPolicies",
    anchor: "device-linking",
    keywords: "link a device tv television wall display kiosk qr code scan sign in without password home network only outside remote привязка устройства тв дисплей код вход без пароля"
  },
  {
    titleKey: "ipReputation",
    section: "securityPolicies",
    anchor: "ip-reputation",
    keywords: "abuseipdb api key reputation abuse confidence score escalate permanent known malicious репутация ip ключ api оценка угрозы"
  },
  {
    titleKey: "deletionProtection",
    section: "securityPolicies",
    anchor: "deletion-protection",
    keywords: "allow deletions only trusted networks read only readonly refuse delete away from home stolen credentials защита удалений только доверенные сети только чтение отклонить удаление"
  },
  {
    titleKey: "backupDownload",
    section: "securityPolicies",
    anchor: "backup-download",
    keywords: "backup download home network only outside internet vpn stolen session database copy leave server скачать резервную копию только домашняя сеть извне интернет впн база данных"
  },
  { titleKey: "addTrustedNetwork", section: "securityTrusted", keywords: "cidr range lan skip lockout добавить доверенную сеть подсеть диапазон" },
  { titleKey: "phoneSyncNetworks", section: "phoneSync", anchor: "phone-sync-networks", keywords: "phone sync backup photosync webdav dav mobile android iphone vpn wireguard tailscale network cidr range lan where from address port copy trusted networks off синхронизация телефонов резервная копия телефона фото сеть подсеть диапазон впн адрес порт скопировать доверенные сети выключена" },
  { titleKey: "scheduledBackups", section: "backup", anchor: "scheduled-backups", keywords: "automatic nightly weekly monthly full minimal keep how many retention of each kind автоматическая резервная копия расписание еженедельно ежемесячно полная минимальная хранение" },
  { titleKey: "containerBackups", section: "backup", anchor: "container-backups", keywords: "container games video restore download upload undo database back up one apart individually контейнер игры видео восстановить скачать загрузить отменить отдельно копия базы" },
  { titleKey: "defaultTheme", section: "appearance", keywords: "new members sign-in screen look тема по умолчанию новые участники экран входа" },
  { titleKey: "sections", section: "applications", keywords: "menu sections hide show switch off on audiobooks ebooks gallery family tree stories games navigation entries household uses разделы меню скрыть показать выключить включить аудиокниги книги галерея семейное древо истории игры навигация" },
  { titleKey: "gamesIntegration", section: "appsSetup", anchor: "app-setup-address", keywords: "games server container reachable version url gateway secret environment variables members showing игры сервер контейнер доступен версия адрес шлюз секрет переменные окружения участники" },
  { titleKey: "gamesEvents", section: "logs", keywords: "games events log refused gateway rejected invitations matches errors audit container record игры события журнал отклонённые шлюз приглашения партии ошибки запись контейнер" },
  { titleKey: "gamesLog", section: "logs", keywords: "games server log docker logs lines tail container output игры журнал сервера строки контейнер вывод" },
  { titleKey: "videoConversion", section: "videoSettings", anchor: "video-conversion", keywords: "video transcode transcoding remux convert memory ram disk ssd cache fast disk storage transcode folder mapped viewers watching at once limit busy ffmpeg gpu intel quick sync quicksync vaapi hardware graphics quality away from home remote outside internet mobile data slow connection 720p 480p bitrate видео графика аппаратное перекодирование преобразование память диск быстрый диск ssd кэш хранение зрители одновременно лимит качество вне дома удалённо мобильный интернет медленное соединение" },
  { titleKey: "videoStorage", section: "videoSettings", anchor: "video-conversion-storage", keywords: "where converted video is kept memory only memory then disk disk only ram ssd cache pool fast disk transcode folder mapped not mapped docker image free space memory for conversion megabytes где хранится преобразованное видео только память память затем диск только диск оперативная память быстрый диск кэш папка transcode не подключена свободное место память для преобразования" },
  { titleKey: "videoKeptFilms", section: "videoDownloads", anchor: "video-copies", keywords: "kept films kept after watching converted all the way through cache reuse shared conversion room for kept video limit gigabytes remove all сохранённые фильмы сохранено после просмотра кэш повторно место для сохранённого видео лимит удалить все" },
  { titleKey: "videoHardwareTest", section: "videoSettings", anchor: "video-conversion", keywords: "hardware test benchmark speed fast enough real time 4k hdr hevc av1 divx gpu cpu how many at once viewers smooth buffering stutter intel arc quick sync vaapi driver changed проверка оборудования тест скорость реальное время видеокарта процессор сколько одновременно зрители плавно подгрузка тормозит драйвер изменился" },
  { titleKey: "videoKeepReady", section: "videoDownloads", anchor: "video-copies", keywords: "keep ready pre-transcode pre-convert convert ahead of time in advance pinned 1080p 720p 480p new episodes season show film держать наготове заранее преобразовать предварительно закреплено новые серии сезон сериал фильм" },
  { titleKey: "videoJobs", section: "videoDownloads", anchor: "video-copies", keywords: "when downloads are prepared queue jobs at once right away when idle at night night window schedule busy server per member limit download speed away from home mbit throttle run now move to top когда готовятся загрузки очередь задачи одновременно сразу когда сервер свободен ночью расписание лимит на участника скорость скачивания вне дома мбит запустить сейчас" },
  { titleKey: "videoCopies", section: "videoDownloads", anchor: "video-copies", keywords: "download offline copies optimized phone tablet cache prepared travel copy limit size gigabytes clear mp4 скачать офлайн копии телефон планшет кэш лимит размер очистить" },
  { titleKey: "videoDetection", section: "videoSettings", anchor: "video-metadata", keywords: "skip intro recap previously on credits next episode detect find automatically fingerprint пропустить заставку ранее титры следующая серия найти автоматически" },
  { titleKey: "videoMetadata", section: "videoSettings", anchor: "video-metadata", keywords: "tmdb themoviedb api key token posters backdrops artwork descriptions plot episode names metadata match постеры обложки фон описания сюжет названия серий метаданные ключ" },
  { titleKey: "gamesGuestLinks", section: "invites", anchor: "games-guest-links", keywords: "games guest link invite outsider friend no account play online match revoke expire игры гость гостевая ссылка пригласить друг без учётной записи партия отозвать" },
  { titleKey: "smtpServer", section: "email", keywords: "host port username password tls outgoing mail сервер порт имя пользователя пароль исходящая почта" },
  { titleKey: "sendTestEmail", section: "email", keywords: "verify smtp check delivery отправить тестовое письмо проверить доставку" },
  { titleKey: "twoFactorAlertsDelivery", section: "email", keywords: "mfa totp codes alert emails двухфакторные коды оповещения безопасности почта" },
  {
    titleKey: "shareNotifications",
    section: "notifications",
    keywords: "notify members when a photo book album is shared with them turn on enable share notification recipient уведомления поделились фото книга альбом включить получатель"
  },
  {
    titleKey: "mapRouting",
    section: "maps",
    anchor: "road-routes",
    keywords: "route roads driving walking cycling openrouteservice api key directions story map itinerary travel маршрут дороги машина пешком велосипед ключ прокладка карта путешествие"
  },
  {
    titleKey: "mapCaching",
    section: "maps",
    anchor: "offline-maps",
    keywords: "offline maps keep maps on this server cache tiles limit size privacy provider sees where storage map data " +
      "хранить карты на сервере офлайн кэш тайлы конфиденциальность провайдер видит хранилище данные карт"
  },
  {
    titleKey: "namedPlaces",
    section: "maps",
    anchor: "named-places",
    keywords: "named places place names reverse geocoding geonames town city where photo was taken places filter update rebuild " +
      "названия мест обратное геокодирование город где сделан снимок фильтр места обновить пересобрать"
  },
  {
    titleKey: "locationDatabase",
    section: "maps",
    anchor: "sign-in-locations",
    keywords: "sign-in locations geoip database country city mmdb dbip geolite maxmind fetch upload remove " +
      "расположение входов геолокация база страна город скачать загрузить удалить"
  },
  {
    titleKey: "houseLibrary",
    section: "storage",
    anchor: "app-storage",
    keywords: "made in the app house library where files go destination recordings narration family tree uploads slideshow movies rendered saved folder сделано в приложении домашняя библиотека куда попадают файлы записи озвучка семейное древо загрузки фильмы слайд-шоу папка"
  },
  {
    titleKey: "photoInboxSetup",
    section: "storage",
    anchor: "app-storage",
    keywords: "photo inbox set up create new inbox scans holding review drop link storage container folder входящие фото создать настроить сканы разбор ссылка контейнер папка"
  },
  {
    titleKey: "inboxScanning",
    section: "mapSetup",
    anchor: "photo-inbox",
    keywords: "photo inbox scanning scan sources back sides two-sided prints scanned both sides flip epson fastfoto _b _back pattern pairing rule входящие фото сканирование источники обороты обратная сторона двусторонние отпечатки эпсон правило"
  },
  {
    titleKey: "recordingsLibrary",
    section: "storage",
    anchor: "app-storage",
    keywords: "story narration audio recording voice record microphone library destination where recordings saved озвучка история запись аудио голос микрофон библиотека записей куда сохраняются"
  },
  {
    titleKey: "recipeImport",
    section: "storySettings",
    keywords: "recipe import link url fetch page ingredients steps cook cooking food dish allow turn off рецепт импорт ссылка страница ингредиенты шаги готовка блюдо разрешить отключить"
  }
];

function breadcrumbFor(section: ControlSection): string {
  return `${sectionEyebrow(section)} › ${tabLabel(section)}`;
}

// Built on demand rather than once at import time, so title/breadcrumb always
// reflect the language active when a caller asks — see the file header note.
export function getControlSearchEntries(): ControlSearchEntry[] {
  return [
    ...ALL_TABS.map((tab) => ({
      id: `tab:${tab.section}`,
      title: tabLabel(tab.section),
      breadcrumb: sectionEyebrow(tab.section),
      href: sectionHref(tab.section),
      keywords: `${sectionEyebrow(tab.section)} ${TAB_KEYWORDS[tab.section] ?? ""}`
    })),
    ...SETTING_ENTRIES.map((entry, index) => ({
      id: `setting:${index}`,
      title: i18n.t(`control:search.settings.${entry.titleKey}`),
      breadcrumb: breadcrumbFor(entry.section),
      href: `${entry.page ? diagnosticsPartHref(entry.page, entry.tab) : sectionHref(entry.section)}${entry.anchor ? `#${entry.anchor}` : ""}`,
      keywords: entry.keywords
    })),
    // Reader tokens left the control panel for Profile (they are each person's
    // own), but an administrator who has always found them here still can.
    {
      id: "profile:readerAccess",
      title: i18n.t("profile.tabs.readerAccess"),
      breadcrumb: i18n.t("nav.profile"),
      href: profileAnchorHref("readerAccess"),
      keywords: "opds catalog token koreader thorium moon+ reader ereader e-reader basic auth device create qr " +
        "каталог токен читалка электронная книга устройство создать"
    }
  ];
}

// Ranked substring match over title then keywords. Deliberately not fuzzy: with
// ~40 entries, typo-tolerance buys little and mostly surfaces confusing results.
// Multi-word queries must match every word somewhere, so "email test" works.
export function searchControlPanel(query: string): ControlSearchEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const scored: { entry: ControlSearchEntry; score: number }[] = [];

  for (const entry of getControlSearchEntries()) {
    const title = entry.title.toLowerCase();
    const haystack = `${title} ${entry.breadcrumb.toLowerCase()} ${entry.keywords.toLowerCase()}`;
    if (!words.every((word) => haystack.includes(word))) continue;

    // Prefer a title hit over a keyword-only hit, and a prefix over a mid-word one.
    let score = 0;
    for (const word of words) {
      if (title.startsWith(word)) score += 3;
      else if (title.includes(word)) score += 2;
      else score += 1;
    }
    scored.push({ entry, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .map((hit) => hit.entry);
}
