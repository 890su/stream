// viber-db: read Viber Desktop's encrypted viber.db through Viber's own Qt SQLite plugin (SEE codec).
// Usage: viber-db <db path> <key file> <sql> [bind values...]  -> one JSON object per row on stdout.
// Built with rpath /opt/viber/lib (Viber's Qt) and loads plugins from /opt/viber/plugins (Dockerfile).
// Read-only: the database is opened with QSQLITE_OPEN_READONLY; Viber keeps writing it alongside (WAL).
// Exit codes: 2 usage or no key file · 3 cannot open or the key is wrong · 4 the query failed.
#include <QCoreApplication>
#include <QFile>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSqlDatabase>
#include <QSqlError>
#include <QSqlQuery>
#include <QSqlRecord>
#include <cstdio>

int main(int argc, char **argv) {
    QCoreApplication::addLibraryPath(QStringLiteral("/opt/viber/plugins"));   // Viber's own SQLite plugin (SEE)
    QCoreApplication app(argc, argv);
    if (argc < 4) {
        fprintf(stderr, "usage: viber-db <db> <keyfile> <sql> [binds...]\n");
        return 2;
    }
    QFile kf(QString::fromLocal8Bit(argv[2]));
    if (!kf.open(QIODevice::ReadOnly)) {
        fprintf(stderr, "no key file\n");
        return 2;
    }
    const QString key = QString::fromLatin1(kf.readAll()).trimmed();
    int rc = 0;
    {
        QSqlDatabase db = QSqlDatabase::addDatabase("QSQLITE", "viber");
        db.setDatabaseName(QString::fromLocal8Bit(argv[1]));
        db.setConnectOptions("QSQLITE_OPEN_READONLY;QSQLITE_BUSY_TIMEOUT=5000");
        if (!db.open()) {
            fprintf(stderr, "open: %s\n", qPrintable(db.lastError().text()));
            return 3;
        }
        QSqlQuery q(db);
        if (!q.exec(QString("PRAGMA hexkey='%1'").arg(key))) {
            fprintf(stderr, "key: %s\n", qPrintable(q.lastError().text()));
            return 3;
        }
        QSqlQuery s(db);
        s.setForwardOnly(true);
        if (!s.prepare(QString::fromUtf8(argv[3]))) {
            fprintf(stderr, "prepare: %s\n", qPrintable(s.lastError().text()));
            return 4;
        }
        for (int i = 4; i < argc; ++i) s.addBindValue(QString::fromUtf8(argv[i]));
        if (!s.exec()) {
            fprintf(stderr, "exec: %s\n", qPrintable(s.lastError().text()));
            return 4;
        }
        while (s.next()) {
            const QSqlRecord r = s.record();
            QJsonObject o;
            for (int i = 0; i < r.count(); ++i) {
                const QVariant v = s.value(i);
                o.insert(r.fieldName(i), v.isNull() ? QJsonValue() : QJsonValue::fromVariant(v));
            }
            const QByteArray line = QJsonDocument(o).toJson(QJsonDocument::Compact);
            fwrite(line.constData(), 1, line.size(), stdout);
            fputc('\n', stdout);
        }
        s.finish();
        db.close();
    }
    QSqlDatabase::removeDatabase("viber");
    return rc;
}
