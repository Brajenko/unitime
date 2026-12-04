workspace "Unitime" "Контекст и контейнеры прототипа поиска общего времени" {
    model {
        captain = person "Капитан" "Создаёт команду, выбирает окно и фиксирует встречу."
        member = person "Участник" "Вступает, предоставляет занятость и открывает встречу."
        providers = softwareSystem "Календарные провайдеры" "Google Calendar, Яндекс, Apple iCloud и публичные ICS."
        unitime = softwareSystem "Unitime" "Показывает команде общее свободное время и сохраняет встречи." {
            web = container "Веб" "Интерфейс календаря и проксирование API." "React, TypeScript, Nginx"
            api = container "API" "Вход, команды, занятость, постановка синка и фиксация встречи." "Python, FastAPI"
            db = container "База данных" "Команды, интервалы, встречи и надёжная очередь задач." "PostgreSQL 16" "Database"
            redis = container "Брокер и кеш" "Сообщения Celery, сессии, кеш и OAuth state." "Redis 7" "Database"
            relay = container "Relay" "Публикует готовые задания из БД в брокер." "Python"
            worker = container "Воркер" "Получает интервалы и фиксирует покрытие и результат импорта." "Celery"
            beat = container "Планировщик" "Периодически запускает постановку синков." "Celery Beat"
        }
        unitime -> providers "Получает список календарей и читает занятость" "HTTPS, OAuth 2.0, CalDAV, FreeBusy, ICS"
        captain -> web "Создаёт команду и фиксирует слот" "HTTP(S)"
        member -> web "Вступает, задаёт занятость и читает встречу" "HTTP(S)"
        web -> api "Проксирует запросы интерфейса" "HTTP/JSON"
        api -> db "Читает данные, записывает встречи и задания синка" "PostgreSQL/TCP"
        api -> redis "Читает сессии и кеш сетки" "RESP/TCP"
        api -> providers "Получает токены Google и списки календарей" "HTTPS, OAuth 2.0, CalDAV"
        relay -> db "Выбирает задания и отмечает публикацию" "PostgreSQL/TCP"
        relay -> redis "Публикует задание" "RESP/TCP"
        worker -> redis "Получает и подтверждает сообщения" "RESP/TCP"
        worker -> db "Сохраняет интервалы, покрытие и состояние задания" "PostgreSQL/TCP"
        worker -> providers "Импортирует занятость" "HTTPS, CalDAV, FreeBusy, ICS"
        beat -> redis "Публикует команду периодического опроса" "RESP/TCP"
    }
    views {
        systemContext unitime "Context" "Роли и внешние календари" {
            include *
            autoLayout lr
        }
        container unitime "Containers" "Контейнеры Unitime в сборке прототипа" {
            include *
            autoLayout lr
        }
        styles {
            element "Person" {
                shape Person
            }
            element "Database" {
                shape Cylinder
            }
        }
    }
}
