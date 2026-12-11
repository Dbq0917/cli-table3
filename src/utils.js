const stringWidth = require('string-width');

function codeRegex(capture) {
  return capture ? /\u001b\[((?:\d*;){0,5}\d*)m/g : /\u001b\[(?:\d*;){0,5}\d*m/g;
}

function strlen(str) {
  let code = codeRegex();
  let stripped = ('' + str).replace(code, '');
  let split = stripped.split('\n');
  return split.reduce(function (memo, s) {
    let width = stringWidth(s);
    return width > memo ? width : memo;
  }, 0);
}

function repeat(str, times) {
  if (times <= 0) return '';
  if (typeof str === 'string' && str.length === 1) return str.repeat(times);
  return Array(times + 1).join(str);
}

function stripAnsi(str) {
  return ('' + str).replace(codeRegex(), '');
}

function displayWidth(str) {
  return stringWidth(stripAnsi(str));
}

const codePointWidthCache = Object.create(null);

function codePointWidth(code) {
  let width = codePointWidthCache[code];
  if (width === undefined) {
    width = stringWidth(String.fromCodePoint(code));
    codePointWidthCache[code] = width;
  }
  return width;
}

function decimalPad(str, len, padChar, decimalTab) {
  const plain = stripAnsi(str);
  const dotIndex = plain.indexOf('.');
  if (dotIndex < 0 || !Number.isFinite(decimalTab)) {
    return pad(str, len, padChar, 'right');
  }

  const beforeDot = displayWidth(plain.slice(0, dotIndex));
  const afterDot = displayWidth(plain.slice(dotIndex + 1));
  let leftPadding = Math.max(0, decimalTab - beforeDot);
  let rightPadding = len - decimalTab - 1 - afterDot;

  if (rightPadding < 0) {
    leftPadding = Math.max(0, leftPadding + rightPadding);
    rightPadding = 0;
  }

  return repeat(padChar, leftPadding) + str + repeat(padChar, rightPadding);
}

function pad(str, len, pad, dir, decimalTab) {
  if (dir === 'decimal') {
    return decimalPad(str, len, pad, decimalTab);
  }
  let length = displayWidth(str);
  if (len + 1 >= length) {
    let padlen = len - length;
    switch (dir) {
      case 'right': {
        str = repeat(pad, padlen) + str;
        break;
      }
      case 'center': {
        let right = Math.ceil(padlen / 2);
        let left = padlen - right;
        str = repeat(pad, left) + str + repeat(pad, right);
        break;
      }
      default: {
        str = str + repeat(pad, padlen);
        break;
      }
    }
  }
  return str;
}

let codeCache = {};

function addToCodeCache(name, on, off) {
  on = '\u001b[' + on + 'm';
  off = '\u001b[' + off + 'm';
  codeCache[on] = { set: name, to: true };
  codeCache[off] = { set: name, to: false };
  codeCache[name] = { on: on, off: off };
}

//https://github.com/Marak/colors.js/blob/master/lib/styles.js
addToCodeCache('bold', 1, 22);
addToCodeCache('italics', 3, 23);
addToCodeCache('underline', 4, 24);
addToCodeCache('inverse', 7, 27);
addToCodeCache('strikethrough', 9, 29);

function updateState(state, controlChars) {
  let controlCode = controlChars[1] ? parseInt(controlChars[1].split(';')[0]) : 0;
  if ((controlCode >= 30 && controlCode <= 39) || (controlCode >= 90 && controlCode <= 97)) {
    state.lastForegroundAdded = controlChars[0];
    return;
  }
  if ((controlCode >= 40 && controlCode <= 49) || (controlCode >= 100 && controlCode <= 107)) {
    state.lastBackgroundAdded = controlChars[0];
    return;
  }
  if (controlCode === 0) {
    for (let i in state) {
      /* istanbul ignore else */
      if (Object.prototype.hasOwnProperty.call(state, i)) {
        delete state[i];
      }
    }
    return;
  }
  let info = codeCache[controlChars[0]];
  if (info) {
    state[info.set] = info.to;
  }
}

function readState(line) {
  let code = codeRegex(true);
  let controlChars = code.exec(line);
  let state = {};
  while (controlChars !== null) {
    updateState(state, controlChars);
    controlChars = code.exec(line);
  }
  return state;
}

function unwindState(state, ret) {
  let lastBackgroundAdded = state.lastBackgroundAdded;
  let lastForegroundAdded = state.lastForegroundAdded;

  delete state.lastBackgroundAdded;
  delete state.lastForegroundAdded;

  Object.keys(state).forEach(function (key) {
    if (state[key]) {
      ret += codeCache[key].off;
    }
  });

  if (lastBackgroundAdded && lastBackgroundAdded != '\u001b[49m') {
    ret += '\u001b[49m';
  }
  if (lastForegroundAdded && lastForegroundAdded != '\u001b[39m') {
    ret += '\u001b[39m';
  }

  return ret;
}

function rewindState(state, ret) {
  let lastBackgroundAdded = state.lastBackgroundAdded;
  let lastForegroundAdded = state.lastForegroundAdded;

  delete state.lastBackgroundAdded;
  delete state.lastForegroundAdded;

  Object.keys(state).forEach(function (key) {
    if (state[key]) {
      ret = codeCache[key].on + ret;
    }
  });

  if (lastBackgroundAdded && lastBackgroundAdded != '\u001b[49m') {
    ret = lastBackgroundAdded + ret;
  }
  if (lastForegroundAdded && lastForegroundAdded != '\u001b[39m') {
    ret = lastForegroundAdded + ret;
  }

  return ret;
}

function truncateWidth(str, desiredLength) {
  if (str.length === strlen(str)) {
    return str.substr(0, desiredLength);
  }

  while (strlen(str) > desiredLength) {
    str = str.slice(0, -1);
  }

  return str;
}

function truncateWidthWithAnsi(str, desiredLength) {
  let code = codeRegex(true);
  let split = str.split(codeRegex());
  let splitIndex = 0;
  let retLen = 0;
  let ret = '';
  let myArray;
  let state = {};

  while (retLen < desiredLength) {
    myArray = code.exec(str);
    let toAdd = split[splitIndex];
    splitIndex++;
    if (retLen + strlen(toAdd) > desiredLength) {
      toAdd = truncateWidth(toAdd, desiredLength - retLen);
    }
    ret += toAdd;
    retLen += strlen(toAdd);

    if (retLen < desiredLength) {
      if (!myArray) {
        break;
      } // full-width chars may cause a whitespace which cannot be filled
      ret += myArray[0];
      updateState(state, myArray);
    }
  }

  return unwindState(state, ret);
}

function truncate(str, desiredLength, truncateChar) {
  truncateChar = truncateChar || '…';
  let lengthOfStr = strlen(str);
  if (lengthOfStr <= desiredLength) {
    return str;
  }
  desiredLength -= strlen(truncateChar);

  let ret = truncateWidthWithAnsi(str, desiredLength);

  ret += truncateChar;

  const hrefTag = '\x1B]8;;\x07';

  if (str.includes(hrefTag) && !ret.includes(hrefTag)) {
    ret += hrefTag;
  }

  return ret;
}

function defaultOptions() {
  return {
    chars: {
      top: '─',
      'top-mid': '┬',
      'top-left': '┌',
      'top-right': '┐',
      bottom: '─',
      'bottom-mid': '┴',
      'bottom-left': '└',
      'bottom-right': '┘',
      left: '│',
      'left-mid': '├',
      mid: '─',
      'mid-mid': '┼',
      right: '│',
      'right-mid': '┤',
      middle: '│',
    },
    truncate: '…',
    colWidths: [],
    rowHeights: [],
    colAligns: [],
    rowAligns: [],
    style: {
      'padding-left': 1,
      'padding-right': 1,
      head: ['red'],
      border: ['grey'],
      compact: false,
    },
    head: [],
  };
}

function mergeOptions(options, defaults) {
  options = options || {};
  defaults = defaults || defaultOptions();
  let ret = Object.assign({}, defaults, options);
  ret.chars = Object.assign({}, defaults.chars, options.chars);
  ret.style = Object.assign({}, defaults.style, options.style);
  return ret;
}

// Wrap on word boundary
function wrapFixedWidth(maxLength, input) {
  if (!Number.isFinite(maxLength) || maxLength <= 0) {
    return input === '' ? [''] : [input];
  }

  const lines = [];
  let line = '';
  let lineWidth = 0;
  const ansi = codeRegex(true);

  for (let index = 0; index < input.length; ) {
    ansi.lastIndex = index;
    const ansiMatch = ansi.exec(input);
    if (ansiMatch && ansiMatch.index === index) {
      line += ansiMatch[0];
      index = ansi.lastIndex;
      continue;
    }

    const code = input.codePointAt(index);
    const char = String.fromCodePoint(code);
    const charWidth = codePointWidth(code);

    if (lineWidth > 0 && lineWidth + charWidth > maxLength) {
      lines.push(line);
      line = '';
      lineWidth = 0;
    }

    line += char;
    lineWidth += charWidth;
    index += code > 0xffff ? 2 : 1;
  }

  if (line.length > 0 || lines.length === 0) {
    lines.push(line);
  }
  return lines;
}

function hardWrapOverflowLines(lines, maxLength) {
  const result = [];
  lines.forEach(function (line) {
    if (displayWidth(line) <= maxLength) {
      result.push(line);
    } else {
      result.push.apply(result, wrapFixedWidth(maxLength, line));
    }
  });
  return result;
}

function wordWrap(maxLength, input) {
  let lines = [];
  let split = input.split(/(\s+)/g);
  let line = [];
  let lineLength = 0;
  let whitespace;
  for (let i = 0; i < split.length; i += 2) {
    let word = split[i];
    let newLength = lineLength + displayWidth(word);
    if (lineLength > 0 && whitespace) {
      newLength += displayWidth(whitespace);
    }
    if (newLength > maxLength) {
      if (lineLength !== 0) {
        lines.push(line.join(''));
      }
      line = [word];
      lineLength = displayWidth(word);
    } else {
      line.push(whitespace || '', word);
      lineLength = newLength;
    }
    whitespace = split[i + 1];
  }
  if (lineLength) {
    lines.push(line.join(''));
  }
  return lines;
}

// Wrap text (ignoring word boundaries)
function textWrap(maxLength, input) {
  return wrapFixedWidth(maxLength, input);
}

function multiLineWordWrap(maxLength, input, wrapOnWordBoundary = true) {
  let output = [];
  input = input.split('\n');
  const handler = wrapOnWordBoundary ? wordWrap : textWrap;
  for (let i = 0; i < input.length; i++) {
    output.push.apply(output, handler(maxLength, input[i]));
  }
  return output;
}

function colorizeLines(input) {
  let state = {};
  let output = [];
  for (let i = 0; i < input.length; i++) {
    let line = rewindState(state, input[i]);
    state = readState(line);
    let temp = Object.assign({}, state);
    output.push(unwindState(temp, line));
  }
  return output;
}

/**
 * Credit: Matheus Sampaio https://github.com/matheussampaio
 */
function hyperlink(url, text) {
  const OSC = '\u001B]';
  const BEL = '\u0007';
  const SEP = ';';

  return [OSC, '8', SEP, SEP, url || text, BEL, text, OSC, '8', SEP, SEP, BEL].join('');
}

/**
 * Parse hex value from string like 'hex(#ff00aa)', 'bgHex(#f00aa)'.
 *
 * @param {string} text
 * @return {string} Return a hex value, e.g. '#ff00aa'. If hex value is invalid, return black.
 */
function parseHexValue(text) {
  const regex = /#[0-9a-fA-F]{3,6}/;
  const [value] = text.match(regex) || ['#000'];

  return value;
}

module.exports = {
  strlen: strlen,
  stripAnsi: stripAnsi,
  displayWidth: displayWidth,
  repeat: repeat,
  pad: pad,
  truncate: truncate,
  mergeOptions: mergeOptions,
  wordWrap: multiLineWordWrap,
  wrapFixedWidth: wrapFixedWidth,
  hardWrapOverflowLines: hardWrapOverflowLines,
  colorizeLines: colorizeLines,
  hyperlink,
  parseHexValue,
};
