`wicked-city-creators.json` — публичный ответ официального API https://graphql.anilist.co,
полученный 06.12.2026 для `Media(id:1107,type:ANIME)` (Wicked City / Youjuu Toshi).
Шесть последовательных страниц `staff(page:N,perPage:25,sort:ID)`; у первой страницы
дополнительно запрошены все `studios`. Поля: media `id/idMal`, staff `pageInfo/currentPage/hasNextPage`,
`edges/role/node/id/name/full`, studios `pageInfo/hasNextPage/nodes/id/name/isAnimationStudio`.
В ответе 141 staff credit, включая три пустые строки role на странице 6. Они не являются
режиссёрами; фикстура воспроизводит отклонение всего состава прежней проверкой.
