const Table = require('..');
const utils = require('../src/utils');

function visibleWidth(value) {
  return utils.displayWidth(value);
}

function stripAnsi(value) {
  return utils.stripAnsi(value);
}

function reportLines(output) {
  return output.split('\n').map(stripAnsi);
}

function decimalDisplayPositions(lines, amounts) {
  return amounts.map((amount) => {
    const line = lines.find((candidate) => candidate.includes(amount));
    const dotIndex = line.indexOf('.');
    return visibleWidth(line.slice(0, dotIndex));
  });
}

describe('large text report layout', () => {
  it('wraps CJK text by display width and preserves every character', () => {
    const description = '一'.repeat(260);
    const table = new Table({
      style: { head: [], border: [] },
      colWidths: [40],
      wordWrap: true,
      wrapOnWordBoundary: false,
    });
    table.push([{ content: description }]);

    const lines = reportLines(table.toString());
    const contentSegments = lines
      .filter((line) => line.startsWith('│') && line.endsWith('│'))
      .map((line) => line.slice(1, -1));

    const recovered = contentSegments.map((segment) => segment.slice(1, -1).replace(/\s+$/g, '')).join('');

    expect([...recovered]).toHaveLength(260);
    expect(recovered).toBe(description);
    expect(Math.max(...contentSegments.map(visibleWidth))).toBeLessThanOrEqual(40);
  });

  it('aligns decimal points on one terminal column', () => {
    const table = new Table({
      head: ['金额'],
      style: { head: [], border: [] },
      colWidths: [12],
      colAligns: ['decimal'],
      wordWrap: true,
      wrapOnWordBoundary: false,
    });
    table.push(['128.50'], ['9.9'], ['12345.678']);

    const positions = decimalDisplayPositions(reportLines(table.toString()), ['128.50', '9.9', '12345.678']);

    expect(positions).toEqual([7, 7, 7]);
  });

  it('keeps an 80-column maximum when reported widths overflow the border accounting', () => {
    const table = new Table({
      head: ['A', 'B', 'C'],
      style: { head: [], border: [] },
      maxWidth: 80,
      colWidths: [26, 26, 26],
      wordWrap: true,
      wrapOnWordBoundary: false,
    });
    table.push(['日期编号'.repeat(3), '商品说明'.repeat(20), '金额'.repeat(5)]);

    const lines = reportLines(table.toString());

    expect(Math.max(...lines.map(visibleWidth))).toBeLessThanOrEqual(80);
  });

  it('renders a 20,000-row five-column daily report within the time budget', () => {
    jest.setTimeout(30000);

    const count = 20000;
    const specialIndex = 12345;
    const longDescription = '商'.repeat(260);
    const normalDescription = '生鲜冷链保温袋说明完整';
    const amounts = ['128.50', '9.9', '12345.678'];
    const table = new Table({
      head: ['日期', '订单号', '商品说明', '金额', '占比'],
      style: { head: [], border: [] },
      wordWrap: true,
      wrapOnWordBoundary: false,
      colWidths: [12, 10, 32, 11, 9],
      colAligns: ['left', 'left', 'left', 'decimal', 'right'],
    });

    for (let index = 0; index < count; index += 1) {
      const day = String((index % 28) + 1).padStart(2, '0');
      const order = `NO${String(100000 + (index % 100000))}`;
      const description = index === specialIndex ? longDescription : normalDescription;
      const amount = amounts[index % 3];
      const ratio = `${(index % 97) + 1}.${String(index % 10).padStart(2, '0')}%`;
      table.push([`2026-12-${day}`, order, description, amount, ratio]);
    }

    const started = Date.now();
    const output = table.toString();
    const elapsed = Date.now() - started;
    const lines = reportLines(output);

    expect(elapsed).toBeLessThan(8000);
    expect(Math.max(...lines.map(visibleWidth))).toBeLessThanOrEqual(80);
    expect((output.match(/商/g) || []).length).toBe(261);
    expect(decimalDisplayPositions(lines.slice(2, 8), amounts)).toEqual([64, 64, 64]);
  });
});
