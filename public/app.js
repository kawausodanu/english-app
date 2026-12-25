import { playSpeech, speechSupported, stopSpeech } from "./speech.js";

const byId = (id) => document.getElementById(id);
const input = byId("word-input");
const clearButton = byId("clear-search");
const results = byId("results");
const headword = byId("headword");
const meanings = byId("meanings");
const images = byId("images");
const examples = byId("examples");
const collocations = byId("collocations");
const exampleSection = byId("examples-section");
const collocationSection = byId("collocations-section");
const definitionStatus = byId("definition-status");
const imageStatus = byId("images-status");
const wordSpeechStatus = byId("word-speech-status");
const exampleSpeechStatus = byId("example-speech-status");
const offlineMessage = "オフラインです。インターネットに接続してお試しください。";

let activeSearch;
let exampleLanguage = "en-US";

const partLabels = {
  noun: "名詞", verb: "動詞", adjective: "形容詞", adverb: "副詞",
  pronoun: "代名詞", preposition: "前置詞", conjunction: "接続詞", interjection: "間投詞",
  determiner: "限定詞", article: "冠詞", auxiliary: "助動詞", numeral: "数詞",
  particle: "小辞", phrase: "句", abbreviation: "略語", other: "その他",
};

function showStatus(element, message, state = "notice") {
  element.textContent = message;
  element.hidden = !message;
  element.dataset.state = state;
}

function cloneTemplate(id) {
  return byId(id).content.firstElementChild.cloneNode(true);
}

function updateWord(word, isSample) {
  showStatus(byId("empty-status"), "");
  headword.textContent = word;
  byId("sample-badge").hidden = !isSample;
  results.hidden = false;

  const google = new URL("https://www.google.com/search");
  google.search = new URLSearchParams({ tbm: "isch", q: word }).toString();
  byId("google-images").href = google.href;
}

function play(text, language, button, status) {
  showStatus(wordSpeechStatus, "");
  showStatus(exampleSpeechStatus, "");
  const rate = Number(document.querySelector('input[name="speed"]:checked').value);
  playSpeech(text, language, rate, button, () => {
    showStatus(status, "音声を再生できませんでした。端末の音声設定をご確認ください。", "error");
  });
}

for (const button of document.querySelectorAll(".word-button")) {
  button.disabled = !speechSupported;
  button.addEventListener("click", () => {
    exampleLanguage = button.dataset.language;
    play(headword.textContent, exampleLanguage, button, wordSpeechStatus);
  });
}

function renderDefinition(definition) {
  // APIの文字列はすべてテキストノードとして表示する。
  meanings.replaceChildren(...definition.meanings.map((entry) => {
    const item = cloneTemplate("meaning-template");
    const badge = item.querySelector(".part-of-speech");
    badge.textContent = partLabels[entry.part_of_speech] ?? partLabels.other;
    badge.dataset.part = entry.part_of_speech;
    item.querySelector("h3").textContent = entry.translation;
    item.querySelector("p").textContent = entry.nuance;
    return item;
  }));
  meanings.hidden = false;

  examples.replaceChildren(...definition.examples.map((entry, index) => {
    const item = cloneTemplate("example-template");
    item.querySelector(".example-english").textContent = entry.english;
    item.querySelector(".example-japanese").textContent = entry.japanese;
    const button = item.querySelector("button");
    button.setAttribute("aria-label", `例文${index + 1}を読み上げる`);
    button.disabled = !speechSupported;
    button.addEventListener("click", () => play(entry.english, exampleLanguage, button, exampleSpeechStatus));
    return item;
  }));
  exampleSection.hidden = definition.examples.length === 0;

  collocations.replaceChildren(...definition.collocations.map((entry) => {
    const item = document.createElement("div");
    const english = document.createElement("dt");
    const japanese = document.createElement("dd");
    english.lang = "en";
    english.textContent = entry.english;
    japanese.textContent = entry.japanese;
    item.append(english, japanese);
    return item;
  }));
  collocationSection.hidden = definition.collocations.length === 0;
  showStatus(definitionStatus, "");
}

function imageUrl(value, isSample, isThumbnail) {
  if (typeof value !== "string") return;
  try {
    const url = isSample ? new URL(value, location.href) : new URL(value);
    if (url.username || url.password) return;
    if (isSample) {
      const demoDirectory = new URL("./demo/", location.href);
      if (url.origin === demoDirectory.origin && url.pathname.startsWith(demoDirectory.pathname)) return url.href;
    } else if (url.protocol === "https:" || (!isThumbnail && url.protocol === "http:")) {
      return url.href;
    }
  } catch {
    // 不正なURLを含む項目だけを非表示にする。
  }
}

function renderImages(data) {
  const isSample = data.source === "mock";
  byId("images-source").textContent = isSample ? "サンプル画像" : "Brave Search";
  const items = [];
  for (const entry of data.images.slice(0, 6)) {
    const linkUrl = imageUrl(entry.sourceUrl, isSample, false);
    const thumbnailUrl = imageUrl(entry.thumbnailUrl, isSample, true);
    if (!linkUrl || !thumbnailUrl) continue;

    const item = cloneTemplate("image-template");
    const link = item.querySelector("a");
    const thumbnail = item.querySelector("img");
    link.href = linkUrl;
    link.setAttribute("aria-label", `${entry.title}（${isSample ? "サンプル画像" : "出典ページ"}を開く）`);
    thumbnail.alt = entry.title;
    thumbnail.loading = "lazy";
    thumbnail.addEventListener("error", () => {
      thumbnail.hidden = true;
      link.dataset.unavailable = "true";
    }, { once: true });
    thumbnail.src = thumbnailUrl;
    items.push(item);
  }
  images.replaceChildren(...items);
  images.hidden = items.length === 0;
  showStatus(imageStatus, items.length ? "" : "関連画像が見つかりませんでした。");
}

async function getApiResult(endpoint, signal) {
  const response = await fetch(endpoint, {
    signal,
    redirect: "manual",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (response.type === "opaqueredirect" || response.status === 401 || response.status === 403) {
    throw new Error("ページを開き直し、Cloudflare Accessで認証してください。");
  }
  const body = await response.json().catch(() => undefined);
  if (!response.ok || !body) throw new Error(body?.error ?? "検索結果を取得できませんでした。");
  return body;
}

async function loadResult(endpoint, search, render, status, networkError) {
  try {
    const data = await getApiResult(endpoint, search.signal);
    // Abort後に古い通信が完了しても、画面は現在の検索だけが更新する。
    if (activeSearch === search) render(data);
  } catch (error) {
    if (activeSearch !== search) return;
    const message = !navigator.onLine ? offlineMessage : error instanceof TypeError ? networkError : error.message;
    showStatus(status, message, "error");
  }
}

byId("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const word = input.value.trim();
  if (!word) return;

  activeSearch?.abort();
  const search = new AbortController();
  activeSearch = search;
  stopSpeech();
  updateWord(word, false);
  input.value = word;
  input.blur();
  clearButton.hidden = false;
  window.scrollTo(0, 0);

  meanings.hidden = true;
  images.hidden = true;
  exampleSection.hidden = true;
  collocationSection.hidden = true;
  byId("images-source").textContent = "";
  showStatus(exampleSpeechStatus, "");
  showStatus(wordSpeechStatus, speechSupported ? "" : "このブラウザは音声再生に対応していません。");

  if (!navigator.onLine) {
    showStatus(definitionStatus, offlineMessage, "error");
    showStatus(imageStatus, "画像検索にもインターネット接続が必要です。", "error");
    return;
  }

  showStatus(byId("search-status"), `${word} を検索中`);
  showStatus(definitionStatus, "意味と例文を取得しています…", "loading");
  showStatus(imageStatus, "関連画像を検索しています…", "loading");

  const query = new URLSearchParams({ word });
  void loadResult(`./api/definition?${query}`, search, (data) => {
    if (data.source === "mock") byId("sample-badge").hidden = false;
    renderDefinition(data);
  }, definitionStatus, "辞書APIに接続できませんでした。");
  void loadResult(`./api/images?${query}`, search, renderImages, imageStatus, "画像検索APIに接続できませんでした。");
});

input.addEventListener("input", () => { clearButton.hidden = !input.value; });
clearButton.addEventListener("click", () => {
  input.value = "";
  clearButton.hidden = true;
  input.focus();
});

async function showSample() {
  try {
    // 初回画面は同梱サンプルを使う。検索APIを呼ぶのはフォーム送信時だけ。
    const response = await fetch("./demo/clutter.json");
    if (!response.ok) throw new Error();
    const sample = await response.json();
    if (activeSearch) return;
    updateWord(sample.definition.word, true);
    renderDefinition(sample.definition);
    renderImages({ images: sample.images, source: "mock" });
    if (!speechSupported) showStatus(wordSpeechStatus, "このブラウザは音声再生に対応していません。");
  } catch {
    if (!activeSearch) {
      showStatus(byId("empty-status"), navigator.onLine ? "検索する英単語を入力してください。" : offlineMessage);
    }
  }
}

void showSample();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // プライベートブラウズなどで登録できなくても、オンライン検索は続けられる。
    });
  }, { once: true });
}
