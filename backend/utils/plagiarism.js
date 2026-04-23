const STOP_WORDS = new Set([
  'the','a','an','is','are','was','were','be','been','being','have','has','had',
  'do','does','did','will','would','could','should','may','might','shall','can',
  'to','of','in','for','on','with','at','by','from','as','into','through','during',
  'before','after','above','below','between','under','again','further','then','once',
  'and','but','or','nor','not','so','yet','both','either','neither','each','every',
  'all','any','few','more','most','other','some','such','no','only','own','same',
  'than','too','very','just','because','if','when','where','how','what','which',
  'who','whom','this','that','these','those','i','me','my','we','our','you','your',
  'he','him','his','she','her','it','its','they','them','their','about','also',
]);

function preprocess(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  return text.split(/\s+/).filter(w => w.length > 1);
}

function removeStopWords(words) {
  return words.filter(w => !STOP_WORDS.has(w));
}

function createShingles(words, n) {
  const shingles = new Set();
  for (let i = 0; i <= words.length - n; i++) {
    shingles.add(words.slice(i, i + n).join(' '));
  }
  return shingles;
}

function jaccardSimilarity(setA, setB) {
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function cosineSimilarity(wordsA, wordsB) {
  const freqA = {}, freqB = {};
  wordsA.forEach(w => { freqA[w] = (freqA[w] || 0) + 1; });
  wordsB.forEach(w => { freqB[w] = (freqB[w] || 0) + 1; });

  const allWords = new Set([...Object.keys(freqA), ...Object.keys(freqB)]);
  let dot = 0, magA = 0, magB = 0;
  for (const w of allWords) {
    const a = freqA[w] || 0;
    const b = freqB[w] || 0;
    dot += a * b;
    magA += a * a;
    magB += b * b;
  }
  const mag = Math.sqrt(magA) * Math.sqrt(magB);
  return mag > 0 ? dot / mag : 0;
}

function findLongestCommonSubstrings(wordsA, wordsB, minLen, maxResults) {
  const matches = [];
  const used = new Set();

  for (let len = Math.min(25, wordsA.length, wordsB.length); len >= minLen; len--) {
    if (matches.length >= maxResults) break;
    const bGrams = new Set();
    for (let j = 0; j <= wordsB.length - len; j++) {
      bGrams.add(wordsB.slice(j, j + len).join(' '));
    }
    for (let i = 0; i <= wordsA.length - len; i++) {
      if (matches.length >= maxResults) break;
      const phrase = wordsA.slice(i, i + len).join(' ');
      if (bGrams.has(phrase)) {
        const overlaps = [...used].some(u => phrase.includes(u) || u.includes(phrase));
        if (!overlaps) {
          matches.push(phrase);
          used.add(phrase);
        }
      }
    }
  }

  return matches;
}

function analyze(documents) {
  const processed = documents.map(d => {
    const clean = preprocess(d.text);
    const allWords = tokenize(clean);
    const contentWords = removeStopWords(allWords);
    const shingles = createShingles(allWords, 4);
    return { ...d, allWords, contentWords, shingles };
  });

  const pairs = [];

  for (let i = 0; i < processed.length; i++) {
    for (let j = i + 1; j < processed.length; j++) {
      const a = processed[i];
      const b = processed[j];

      if (a.allWords.length < 10 || b.allWords.length < 10) {
        pairs.push({
          studentA: { name: a.studentName, number: a.studentNumber },
          studentB: { name: b.studentName, number: b.studentNumber },
          similarity: 0,
          flag: 'insufficient',
          details: 'Too little text to compare'
        });
        continue;
      }

      const shingleSim = jaccardSimilarity(a.shingles, b.shingles);
      const cosineSim = cosineSimilarity(a.contentWords, b.contentWords);
      const combined = Math.round((0.55 * shingleSim + 0.45 * cosineSim) * 100);

      const matchingPhrases = findLongestCommonSubstrings(a.allWords, b.allWords, 6, 5);

      let flag = 'low';
      if (combined >= 60) flag = 'high';
      else if (combined >= 35) flag = 'medium';

      pairs.push({
        studentA: { name: a.studentName, number: a.studentNumber },
        studentB: { name: b.studentName, number: b.studentNumber },
        similarity: combined,
        shingleScore: Math.round(shingleSim * 100),
        cosineScore: Math.round(cosineSim * 100),
        flag,
        matchingPhrases
      });
    }
  }

  pairs.sort((a, b) => b.similarity - a.similarity);
  return pairs;
}

module.exports = { analyze };
