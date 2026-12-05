export function votesPage(total: number, page: number, duplicateAt?: number) {
  const start = (page - 1) * 200 + 1;
  const end = Math.min(total, start + 199);
  const items = Array.from({ length: end - start + 1 }, (_, index) => {
    const position = start + index;
    const externalId = position === duplicateAt ? 1 : position;
    return `<div class="item"><div class="nameRus"><a href="/film/${externalId}/">Фильм ${position} (2024)</a></div><div class="vote">8</div></div>`;
  }).join("");
  return `<table id="list"><tr><td><div class="navigator"><span class="pagesFromTo">${start}—${end} из ${total}</span></div></td></tr><tr><td><div class="profileFilmsList">${items}</div></td></tr></table>`;
}
