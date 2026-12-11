const utils = require('./utils');
const layoutManager = require('./layout-manager');

const SUPPORTED_CELL_KEYS = { content: true, hAlign: true };

const CHAR_KEYS = [
  ['top', 'top'],
  ['topMid', 'top-mid'],
  ['topLeft', 'top-left'],
  ['topRight', 'top-right'],
  ['bottom', 'bottom'],
  ['bottomMid', 'bottom-mid'],
  ['bottomLeft', 'bottom-left'],
  ['bottomRight', 'bottom-right'],
  ['left', 'left'],
  ['leftMid', 'left-mid'],
  ['mid', 'mid'],
  ['midMid', 'mid-mid'],
  ['right', 'right'],
  ['rightMid', 'right-mid'],
  ['middle', 'middle'],
];

function normalizeChars(chars) {
  const normalized = {};
  CHAR_KEYS.forEach(([camelCase, hyphenated]) => {
    normalized[camelCase] = chars[camelCase] !== undefined ? chars[camelCase] : chars[hyphenated];
  });
  return normalized;
}

function normalizeCell(cell) {
  if (cell === null || cell === undefined) {
    return { content: '', align: undefined };
  }
  if (typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'boolean' || typeof cell === 'bigint') {
    return { content: String(cell), align: undefined };
  }
  if (typeof cell === 'object' && !Array.isArray(cell)) {
    const keys = Object.keys(cell);
    if (keys.some((key) => !SUPPORTED_CELL_KEYS[key])) {
      return null;
    }
    const content = cell.content;
    if (content === null || content === undefined) {
      return { content: '', align: cell.hAlign };
    }
    if (
      typeof content !== 'string' &&
      typeof content !== 'number' &&
      typeof content !== 'boolean' &&
      typeof content !== 'bigint'
    ) {
      return null;
    }
    return { content: String(content), align: cell.hAlign };
  }
  return null;
}

function hasAnsi(text) {
  return text.indexOf('\x1b') !== -1;
}

function collectRows(options, tableRows) {
  if (!Array.isArray(options.head) || options.head.length === 0) {
    return null;
  }
  if (!options.wordWrap) {
    return null;
  }
  if (!options.style || !Array.isArray(options.style.head) || options.style.head.length !== 0) {
    return null;
  }
  if (!Array.isArray(options.style.border) || options.style.border.length !== 0) {
    return null;
  }
  if (options.style.compact === true) {
    return null;
  }
  if (Array.isArray(options.rowAligns) && options.rowAligns.length > 0) {
    return null;
  }
  if (!Array.isArray(tableRows)) {
    return null;
  }

  const head = options.head.map(normalizeCell);
  if (head.some((cell) => cell === null) || head.some((cell) => hasAnsi(cell.content))) {
    return null;
  }

  const rows = [];
  for (const row of tableRows) {
    if (!Array.isArray(row) || row.length !== head.length) {
      return null;
    }
    const normalized = row.map(normalizeCell);
    if (normalized.some((cell) => cell === null) || normalized.some((cell) => hasAnsi(cell.content))) {
      return null;
    }
    rows.push(normalized);
  }

  return { head, rows, columnCount: head.length };
}

function resolveWidths(options, grid) {
  const { columnCount, head, rows } = grid;
  const paddingLeft = Number(options.style['padding-left']) || 0;
  const paddingRight = Number(options.style['padding-right']) || 0;
  const padding = paddingLeft + paddingRight;
  const configured = Array.isArray(options.colWidths) ? options.colWidths : [];
  const rawWidths = new Array(columnCount).fill(0);
  const totalWidths = new Array(columnCount).fill(0);
  const hasWideCharacter = new Array(columnCount).fill(false);
  const decimalColumns = Object.create(null);
  const aligns = options.colAligns || [];

  const inspectCell = (cell, column) => {
    const align = cell.align || aligns[column];
    if (align === 'decimal') {
      decimalColumns[column] = true;
    }
    cell.content.split('\n').forEach((line) => {
      const width = utils.displayWidth(line);
      rawWidths[column] = Math.max(rawWidths[column], width);
      totalWidths[column] += width;
      if (width > Array.from(line).length) {
        hasWideCharacter[column] = true;
      }
    });
  };

  head.forEach(inspectCell);
  rows.forEach((row) => row.forEach(inspectCell));

  const widths = new Array(columnCount);
  for (let column = 0; column < columnCount; column++) {
    const configuredWidth = Number(configured[column]);
    widths[column] =
      Number.isFinite(configuredWidth) && configuredWidth > 0
        ? configuredWidth
        : Math.max(1, rawWidths[column] + padding);
  }

  const maxWidth = Number(options.maxWidth);
  if (Number.isFinite(maxWidth) && maxWidth > 0) {
    const budget = Math.floor(maxWidth) - (columnCount + 1);
    const currentSum = widths.reduce((sum, width) => sum + width, 0);
    if (budget > 0 && currentSum > budget) {
      const minimumWidths = hasWideCharacter.map((hasWide, column) => {
        let minimum = padding + (hasWide ? 2 : 1);
        if (decimalColumns[column]) {
          minimum = Math.max(minimum, padding + rawWidths[column]);
        }
        return minimum;
      });
      const weights = totalWidths.map((width) => Math.max(1, width));
      const fitted = layoutManager.allocateColumnWidths(columnCount, budget, minimumWidths, weights);
      for (let column = 0; column < columnCount; column++) {
        widths[column] = fitted[column];
      }
    }
  }

  return { widths, paddingLeft, paddingRight, decimalColumns };
}

function wrapCellContent(cell, column, layout, wrapOnWordBoundary) {
  const availableWidth = Math.max(0, layout.widths[column] - layout.paddingLeft - layout.paddingRight);
  const lines = [];
  cell.content.split('\n').forEach((explicitLine) => {
    utils.wordWrap(availableWidth, explicitLine, wrapOnWordBoundary).forEach((line) => lines.push(line));
  });
  return lines.length > 0 ? lines : [''];
}

function computeDecimalTabs(options, grid, layout, wrapOnWordBoundary) {
  const tabs = [];
  const aligns = options.colAligns || [];
  const inspect = (cell, column) => {
    const align = cell.align || aligns[column];
    if (align !== 'decimal') return;
    wrapCellContent(cell, column, layout, wrapOnWordBoundary).forEach((line) => {
      const dotIndex = line.indexOf('.');
      if (dotIndex >= 0) {
        tabs[column] = Math.max(tabs[column] || 0, utils.displayWidth(line.slice(0, dotIndex)));
      }
    });
  };
  grid.head.forEach(inspect);
  grid.rows.forEach((row) => row.forEach(inspect));
  return tabs;
}

function borderLine(chars, widths, rowKind, isLast) {
  const parts = [];
  for (let column = 0; column < widths.length; column++) {
    let leftChar;
    if (rowKind === 'top') {
      if (column === 0) {
        leftChar = chars.topLeft;
      } else {
        leftChar = chars.topMid;
      }
      parts.push(leftChar);
      parts.push(utils.repeat(chars.top, widths[column]));
    } else {
      if (column === 0) {
        leftChar = chars.bottomLeft;
      } else {
        leftChar = chars.bottomMid;
      }
      parts.push(leftChar);
      parts.push(utils.repeat(chars.bottom, widths[column]));
    }

    if (column === widths.length - 1 && isLast) {
      parts.push(rowKind === 'top' ? chars.topRight : chars.bottomRight);
    }
  }
  return parts.join('');
}

function midBorderLine(chars, widths) {
  const parts = [];
  for (let column = 0; column < widths.length; column++) {
    const leftChar = column === 0 ? chars.leftMid : chars.midMid;
    parts.push(leftChar);
    parts.push(utils.repeat(chars.mid, widths[column]));
    if (column === widths.length - 1) {
      parts.push(chars.rightMid);
    }
  }
  return parts.join('');
}

function renderContentLine(options, rowCells, lineIndex, lineCounts, wrappedLines, layout, decimalTabs, chars) {
  const { widths, paddingLeft, paddingRight } = layout;
  const aligns = options.colAligns || [];
  const segments = [];

  for (let column = 0; column < widths.length; column++) {
    const cell = rowCells[column];
    const innerWidth = Math.max(0, widths[column] - paddingLeft - paddingRight);
    let line = lineIndex < lineCounts[column] ? wrappedLines[column][lineIndex] : '';
    if (utils.displayWidth(line) > innerWidth) {
      line = utils.truncate(line, innerWidth, options.truncate);
    }
    const align = cell.align || aligns[column] || 'left';
    let content = utils.pad(line, innerWidth, ' ', align === 'decimal' ? 'decimal' : align, decimalTabs[column]);
    const interior = utils.repeat(' ', paddingLeft) + content + utils.repeat(' ', paddingRight);
    const leftBorder = column === 0 ? chars.left : chars.middle;
    segments.push(leftBorder + interior);
    if (column === widths.length - 1) {
      segments.push(chars.right);
    }
  }

  return segments.join('');
}

function renderDenseReport(options, tableRows, headersPresent) {
  if (!headersPresent) {
    return null;
  }

  const grid = collectRows(options, tableRows);
  if (!grid) {
    return null;
  }

  const layout = resolveWidths(options, grid);
  const wrapOnWordBoundary = options.wrapOnWordBoundary !== false;
  const decimalTabs = computeDecimalTabs(options, grid, layout, wrapOnWordBoundary);
  const chars = normalizeChars(options.chars);
  const output = [];

  const renderGridRow = (rowIndex, cells) => {
    const wrappedLines = cells.map((cell, column) => wrapCellContent(cell, column, layout, wrapOnWordBoundary));
    const lineCounts = wrappedLines.map((lines) => lines.length);
    const rowHeight = Math.max(1, ...lineCounts);

    if (rowIndex === 0) {
      output.push(borderLine(chars, layout.widths, 'top', true));
    } else {
      output.push(midBorderLine(chars, layout.widths));
    }

    for (let lineIndex = 0; lineIndex < rowHeight; lineIndex++) {
      output.push(renderContentLine(options, cells, lineIndex, lineCounts, wrappedLines, layout, decimalTabs, chars));
    }

    if (rowIndex === grid.rows.length) {
      output.push(borderLine(chars, layout.widths, 'bottom', true));
    }
  };

  renderGridRow(0, grid.head);
  grid.rows.forEach((row, rowIndex) => {
    renderGridRow(rowIndex + 1, row);
  });

  return output.join('\n');
}

module.exports = {
  renderDenseReport,
  canRenderDense: collectRows,
};
