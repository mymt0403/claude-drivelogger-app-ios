// react-native-maps の、色を配列で渡した線（strokeColors）の描き方を直す。npm ci の後に自動で動く。
//
// 元の描き方は、地図の升目の粗さに合わせて太さを決めるため、傾けた地図では場所によって太さが変わる。
// strokeWidth を地上の長さ（m）として扱い、どの升目でも同じ太さにする。
// 合わせて、線の太さの分だけ範囲を広げ、升目の境で線が欠けないようにする。
// strokeColors を渡さない線は変えない。部品を更新して元の行が見つからなければ、止まる。
/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '..', 'node_modules', 'react-native-maps', 'ios', 'AirMaps');
const mark = '// drivelogger: ';

const patches = {
  'AIRMapPolylineRenderer.m': [
    [
      '    CGFloat lineWidth = (self.lineWidth / zoomScale) * 2.0;\n',
      `    ${mark}lineWidth is in meters, except for snapshots.\n` +
        '    CGFloat lineWidth = _snapshot != nil ? (self.lineWidth / zoomScale) * 2.0 : [self widthInMapPoints];\n',
    ],
    [
      '    CGRect pointsRect = CGPathGetBoundingBox(self.path);\n',
      '    CGFloat margin = [self widthInMapPoints];\n' +
        '    CGRect pointsRect = CGRectInset(CGPathGetBoundingBox(self.path), -margin, -margin);\n',
    ],
    [
      '- (void) drawMapRect:(MKMapRect)mapRect',
      '- (CGFloat) widthInMapPoints\n{\n' +
        '    return self.lineWidth * MKMapPointsPerMeterAtLatitude(_polyline.coordinate.latitude);\n}\n\n' +
        '- (void) drawMapRect:(MKMapRect)mapRect',
    ],
  ],
  'AIRMapPolyline.m': [
    [
      '    return self.polyline.boundingMapRect;\n',
      `    ${mark}leave room for the width of the line.\n` +
        '    MKMapRect rect = self.polyline.boundingMapRect;\n' +
        '    if (self.strokeColors == nil) return rect;\n' +
        '    double margin = self.strokeWidth * MKMapPointsPerMeterAtLatitude(self.polyline.coordinate.latitude);\n' +
        '    return MKMapRectInset(rect, -margin, -margin);\n',
    ],
    [
      '    BOOL answer = [self.polyline intersectsMapRect:mapRect];\n',
      '    if (self.strokeColors != nil) return MKMapRectIntersectsRect([self boundingMapRect], mapRect);\n' +
        '    BOOL answer = [self.polyline intersectsMapRect:mapRect];\n',
    ],
  ],
};

for (const [name, changes] of Object.entries(patches)) {
  const file = path.join(folder, name);
  let code = fs.readFileSync(file, 'utf8');
  if (code.includes(mark)) continue;
  for (const [before, after] of changes) {
    if (code.split(before).length !== 2) {
      console.error(`${name} に、直す行が1つだけ見つからない。部品の変更を確かめる: ${before.trim()}`);
      process.exit(1);
    }
    code = code.replace(before, () => after);
  }
  fs.writeFileSync(file, code);
  console.log(`${name} を直した`);
}
