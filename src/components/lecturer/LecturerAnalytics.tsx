import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Course } from '../../types';
import {
  GradeDistributionAnalytics,
  TeachingAnalyticsAPI,
} from '../../api/teachingAnalytics';

interface LecturerAnalyticsProps {
  courses?: Course[];
}

export const LecturerAnalytics: React.FC<LecturerAnalyticsProps> = ({ courses = [] }) => {
  const [analytics, setAnalytics] = useState<GradeDistributionAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const requestSequence = useRef(0);

  const activeCourse = courses[0];
  const classId = Number(activeCourse?.id);
  const refreshAnalytics = useCallback(async () => {
    if (!Number.isSafeInteger(classId) || classId <= 0) {
      setAnalytics(null);
      setError(null);
      setLoading(false);
      return;
    }

    const requestId = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const result = await TeachingAnalyticsAPI.gradeDistribution(classId);
      if (requestSequence.current === requestId) setAnalytics(result);
    } catch (err) {
      if (requestSequence.current === requestId) {
        setAnalytics(null);
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (requestSequence.current === requestId) setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    void refreshAnalytics();
    const refreshOnFocus = () => void refreshAnalytics();
    window.addEventListener('focus', refreshOnFocus);
    const intervalId = window.setInterval(refreshOnFocus, 30_000);
    return () => {
      requestSequence.current += 1;
      window.removeEventListener('focus', refreshOnFocus);
      window.clearInterval(intervalId);
    };
  }, [refreshAnalytics, refreshVersion]);

  const statCards = analytics
    ? [
        {
          label: 'Điểm trung bình',
          value: analytics.average_grade === null ? '—' : `${analytics.average_grade.toFixed(2)}/10`,
        },
        {
          label: 'Độ lệch chuẩn',
          value: analytics.standard_deviation === null ? '—' : analytics.standard_deviation.toFixed(2),
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-2xl font-black text-slate-900">Phân tích điểm số lớp</h2>
        <p className="mt-1 text-sm text-slate-500">
          Phân bố điểm tổng hợp của sinh viên đã đăng ký và được duyệt trong lớp.
        </p>
      </header>

      {loading ? (
        <div role="status" className="rounded-2xl border bg-white p-6 text-sm text-slate-500">
          Đang tải hoặc cập nhật phân tích điểm số...
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          Không thể tải phân tích điểm số: {error}
        </div>
      ) : analytics ? (
        <>
          <section aria-label="Thống kê điểm số" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {statCards.map((stat) => (
              <div key={stat.label} className="rounded-2xl border bg-white p-4 shadow-xs">
                <p className="text-xs text-slate-500">{stat.label}</p>
                <p className="mt-1 text-xl font-black text-slate-900">{stat.value}</p>
              </div>
            ))}
          </section>

          <section className="rounded-2xl border bg-white p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Phân bố điểm số</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Histogram theo điểm trên thang 10; đường cong chuẩn tham chiếu dùng cùng điểm hợp lệ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefreshVersion((version) => version + 1)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Làm mới dữ liệu
              </button>
            </div>
            {analytics.graded_student_count === 0 ? (
              <div className="flex min-h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 px-5 text-center text-sm text-slate-500">
                Chưa có điểm hợp lệ để vẽ biểu đồ cho lớp này.
              </div>
            ) : (
              <div className="h-72 w-full sm:h-96">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={analytics.histogram} margin={{ top: 12, right: 12, bottom: 4, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="range" tick={{ fontSize: 11 }} label={{ value: 'Điểm (thang 10)', position: 'insideBottom', offset: -2, fontSize: 12 }} />
                    <YAxis allowDecimals={false} width={36} tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value, name) => [
                        typeof value === 'number' ? value.toFixed(name === 'Đường chuẩn tham chiếu' ? 2 : 0) : value,
                        name,
                      ]}
                      labelFormatter={(label) => `Khoảng điểm ${label}`}
                    />
                    <Legend />
                    <Bar dataKey="count" name="Số sinh viên" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="normal_reference"
                      name="Đường chuẩn tham chiếu"
                      stroke="#f97316"
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="mt-4 text-sm font-semibold text-slate-800">{analytics.normality_label}</p>
            <p className="mt-1 text-xs text-slate-500">{analytics.normality_note}</p>
          </section>

          <section className="rounded-2xl border bg-white p-5">
            <h3 className="font-bold text-slate-900">Đề xuất sau phân tích</h3>
            {analytics.recommendations.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Chưa có đủ dữ liệu điểm để đưa ra đề xuất.</p>
            ) : (
              <div className="mt-3 grid gap-3">
                {analytics.recommendations.map((recommendation, index) => (
                  <article key={`${index}-${recommendation.observation}`} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <h4 className="text-sm font-semibold text-slate-900">{recommendation.observation}</h4>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      <span className="font-semibold text-slate-700">Căn cứ: </span>
                      {recommendation.evidence}
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-indigo-800">
                      <span className="font-semibold">Đề xuất: </span>
                      {recommendation.action}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      ) : courses.length > 0 ? (
        <div className="rounded-2xl border bg-white p-6 text-sm text-slate-500">
          Chọn lớp để xem phân tích điểm số.
        </div>
      ) : null}
    </div>
  );
};

export default LecturerAnalytics;
