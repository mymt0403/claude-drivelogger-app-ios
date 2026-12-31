// Android 版のコードで架空の記録を計算し、iOS 版のテストが比べる正解を作る。
// Android 版のフォルダで次のように実行する。Android 版のファイルは変更しない。
//   .\tool\dev.ps1 flutter test --no-pub C:\work\claude-drivelogger-app-ios\tool\make_reference_test.dart
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:drift/drift.dart' show Value;
import 'package:drift/native.dart';
import 'package:drivelogger/data/db/app_database.dart';
import 'package:drivelogger/data/export_service.dart';
import 'package:drivelogger/data/geo/municipality_index.dart';
import 'package:drivelogger/data/track_repository.dart';
import 'package:drivelogger/domain/models.dart';
import 'package:drivelogger/domain/route_playback.dart';
import 'package:drivelogger/domain/track_view.dart';
import 'package:flutter_test/flutter_test.dart';

const out = 'C:/work/claude-drivelogger-app-ios/tests/fixtures';
const started = 1767225600000;

void main() {
  test('正解のデータを作る', () async {
    final work = Directory.systemTemp.createTempSync('drivelogger_reference');
    addTearDown(() => work.deleteSync(recursive: true));
    final db = AppDatabase(NativeDatabase(File('${work.path}/app.db')));
    addTearDown(db.close);
    final places = MunicipalityIndex.decode(
        File('assets/geo/municipalities.bin').readAsBytesSync());
    final tracks = TrackRepository(db,
        placeName: (lat, lon) async => places.lookup(lat, lon));
    final export = ExportService(db, tracks, () async => work);

    await _record(db, 'ref-a', 1);
    await _record(db, 'ref-b', 2);
    for (final (from, to) in [(1, 40), (700, 760), (1450, 1500), (900, 950)]) {
      await tracks.exclude('ref-a', ExcludedSection(fromSeq: from, toSeq: to));
    }
    await tracks.undo('ref-a');
    final back = await tracks.split('ref-b', 1100);

    final ids = ['ref-a', 'ref-b', back];
    final result = <String, Object?>{'ids': ids};
    for (final id in ids) {
      final d = (await tracks.detail(id))!;
      final t = d.track;
      final play = RoutePlayback(t.segments);
      result[id] = {
        'distanceM': t.distanceM,
        'activeMs': t.activeMs,
        'movingMs': t.movingMs,
        'movingDistanceM': t.movingDistanceM,
        'startOffsetMs': t.startOffsetMs,
        'endOffsetMs': t.endOffsetMs,
        'segments': [
          for (final s in t.segments) [s.first.seq, s.last.seq, s.length]
        ],
        'stretches': [
          for (final s in d.stretches)
            [s.band?.name, s.points.first.seq, s.points.last.seq]
        ],
        'marks': [
          for (final m in d.marks) [m.minutes, m.point.seq]
        ],
        'origin': d.summaryRow.originName,
        'destination': d.summaryRow.destinationName,
        'charts': {
          for (final k in ChartKind.values)
            k.name: [
              for (final l in chartSeries(t, k))
                [l.length, l.first.x, l.first.y, l.last.x, l.last.y]
            ]
        },
        'playbackMs': play.durationMs,
        'poses': [
          for (var i = 0; i <= 20; i++) _pose(play.at(play.durationMs * i / 20))
        ],
      };
    }
    Directory(out).createSync(recursive: true);
    File('$out/reference.json').writeAsStringSync(jsonEncode(result));
    for (final f in await export.writeCsv(ids)) {
      f.copySync('$out/reference_${f.uri.pathSegments.last}');
    }
    final gpx = await export.writeGpx(['ref-a']);
    gpx.single.copySync('$out/reference.gpx');
    final backup = await export.writeBackup(DateTime(2027));
    backup.copySync('$out/reference.dlbackup');
  });
}

List<num> _pose(CarPose p) => [
      p.lat,
      p.lon,
      p.headingRad,
      p.elapsedMs,
      p.distanceM,
      p.speedMps,
      RoutePlayback.directionOf(p.headingRad),
    ];

/// 向きと速度が変わり、停車・精度低下・位置飛び・欠損を含む、25分の架空の走行。
Future<void> _record(AppDatabase db, String id, int seed) async {
  final random = math.Random(seed);
  const seconds = 1500;
  final origin = started + seed * 86400000;
  await db.into(db.recordings).insert(RecordingsCompanion.insert(
      id: id,
      startedUtcMs: origin,
      endedUtcMs: Value(origin + (seconds + 5) * 1000),
      utcOffsetMinutes: 540,
      elapsedMs: (seconds + 5) * 1000,
      finished: true,
      intervalMode: 'time',
      intervalValue: 1,
      accuracyMode: 'high',
      altitudeDatum: 'ellipsoid',
      formatVersion: 1));
  // 東京湾の海上から始める。
  var lat = 35.45, lon = 139.75, heading = 1.0, speed = 0.0;
  final points = <TrackPointsCompanion>[];
  for (var i = 1; i <= seconds; i++) {
    final target = i % 300 < 40 ? 0.0 : 5 + 20 * math.sin(i / 90).abs();
    speed += (target - speed) * 0.15;
    heading += (random.nextDouble() - 0.5) * 0.2;
    lat += speed * math.cos(heading) / 111195.08;
    lon +=
        speed * math.sin(heading) / (111195.08 * math.cos(lat * math.pi / 180));
    if (i > 420 && i < 480) continue; // 受信途絶
    final jump = i == 200 || i == 1200;
    points.add(TrackPointsCompanion.insert(
        recordingId: id,
        seq: i,
        timeUtcMs: origin + i * 1000 + random.nextInt(50),
        elapsedMs: i * 1000 + random.nextInt(50),
        lat: lat + (jump ? 0.05 : random.nextDouble() * 1e-5),
        lon: lon + random.nextDouble() * 1e-5,
        speedMps: Value(i % 7 == 0 ? null : speed),
        speedAccuracyMps: Value(i % 5 == 0 ? null : 0.5),
        altitudeM: Value(i % 97 == 0 ? null : 40 + 10 * math.sin(i / 60)),
        verticalAccuracyM: Value(i % 211 == 0 ? 45 : 6),
        horizontalAccuracyM: Value(i % 131 == 0 ? 80 : 4),
        provider: const Value('gps')));
  }
  await db.batch((b) => b.insertAll(db.trackPoints, points));
  for (final (kind, from, to) in [
    (SpanKind.noSignal, 420500, 479500),
    (SpanKind.pause, 600500, 660500),
    (SpanKind.pause, 995000, 1010500),
  ]) {
    await db.into(db.spans).insert(SpansCompanion.insert(
        recordingId: id, kind: kind, startMs: from, endMs: Value(to)));
  }
}
