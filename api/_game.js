// The game for a screening night (Andrew, 2026-12-03). His quiz, word for word as he pasted it, and the questions he
// asks the room afterwards, which are the five pre-show questions on the deck. {city} is the screening's area.
// `correct` is the index of the right option. It never leaves the server before he shows the answer.
export const TITLE = 'Coptic Orthodoxy in North America';

export const QUIZ = [
  { text: 'The Coptic Orthodox Church traces its start to St. Mark in Egypt in the first century. What does the word "Copt" mean?',
    options: ['Christian', 'Egyptian', 'Ancient', 'Orthodox'], correct: 1,
    explain: '"Copt" comes from the Greek word for Egyptian, Aigyptios. It became Qibt in Arabic and Copt in English.' },
  { text: 'You are a new Coptic priest about to be assigned to a North American diocese. Which of these is NOT a place you could be sent?',
    options: ['Diocese of the Southern United States', 'Diocese of Ottawa, Montreal, and Eastern Canada', 'Diocese of Ohio, Michigan, and Indiana', 'Diocese of the Pacific Northwest'], correct: 3,
    explain: 'There is no Diocese of the Pacific Northwest. The other three are real.' },
  { text: 'Very few Copts lived in the US before the 1960s. Before 1965, a quota system allowed about how many Egyptians into the country each year?',
    options: ['100', '1,000', '10,000', '25,000'], correct: 0,
    explain: "Egypt's quota was 100, the minimum any country could get. A 1965 law ended the quota system, and the first big wave of Coptic immigration came right after." },
  { text: 'If you visited a different Coptic church in North America every Sunday, about how many years would it take to see them all?',
    options: ['1 year', '3 years', '7 years', '10 years'], correct: 2,
    explain: 'There are about 350 Coptic churches in North America, around 260 in the US and 90 in Canada. At 52 Sundays a year, that is close to 7 years.' },
  { text: 'Some of the most famous Egyptians in the world are Copts. Which one of these famous people is NOT Coptic?',
    options: ['Rami Malek', 'Mena Massoud', 'Mo Salah', 'Boutros Boutros-Ghali'], correct: 2,
    explain: 'Mo Salah is Egyptian, but he is Muslim. Rami Malek (Bohemian Rhapsody), Mena Massoud (Aladdin), and Boutros Boutros-Ghali (former head of the United Nations) all come from Coptic families.' },
  { text: 'Before there were any Coptic churches in the US, one priest served the whole continent. The first Coptic parish in North America was started in 1964 in which city?',
    options: ['St. Louis', 'Los Angeles', 'New York', 'Toronto'], correct: 3,
    explain: 'Fr. Marcos Marcos was ordained in 1964 to serve Copts across all of North America, and he was based in Toronto. The first US churches came a few years later in Los Angeles and Jersey City.' },
  { text: 'The Coptic church keeps its own calendar, with its own months and a new year in September. It counts its years from what event?',
    options: ['The birth of Christ', "The start of Emperor Diocletian's reign", "St. Mark's arrival in Egypt", 'The Council of Nicaea'], correct: 1,
    explain: 'Year 1 is 284 AD, the year Diocletian became emperor. His reign brought heavy persecution of Christians in Egypt, so the calendar is called the Era of the Martyrs.' },
  { text: 'A single man gets ordained as a Coptic priest. A few years later he meets someone. Can he get married?',
    options: ['Yes, any time', "Yes, with the bishop's permission", 'No, he had to marry before he was ordained', 'No, Coptic priests are never married'], correct: 2,
    explain: 'Coptic priests can be married, but only if the wedding came before ordination.' },
  { text: 'Walk into any Coptic church and you will hear people greet the priest with the same word. In the Coptic church, we call priests "Abouna." What does that mean?',
    options: ['Our father', 'Teacher', 'Shepherd', 'Holy one'], correct: 0,
    explain: 'Abouna is Arabic for "our father."' },
  { text: 'The priest\'s wife has a title too, and it comes from a different language. We call a priest\'s wife "Tasoni." What does that mean?',
    options: ['Our mother', 'Servant', 'My sister', 'Blessed one'], correct: 2,
    explain: 'Tasoni is Coptic for "my sister." Abouna is Arabic and Tasoni is Coptic.' }
];

export const ASKS = [
  'What should I definitely eat here in this city for under 30 bucks?',
  "What's the most {city}-y place for a visitor that they might not know about?",
  "What's the congregation like here compared to other places?",
  "Where do you go that's not the church that you feel connected to God?",
  'What was your favorite retreat and why?'
];
