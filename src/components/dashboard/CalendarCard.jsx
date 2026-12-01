import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatInTimeZone } from "date-fns-tz";
import { FiCalendar, FiPlus, FiChevronRight, FiLock } from "react-icons/fi";
import { useAuth } from "../../store/auth";
import { getLockState } from "../../lib/subscriptionLock";
import { eventToCalendarItem, toInputTime } from "../calendar/eventUtils";

const IST = "Asia/Kolkata";
const MAX_ITEMS = 3;

const dayKey = (date) => formatInTimeZone(date, IST, "yyyy-MM-dd");

// Orders by day, then by start time; items without a readable time come first
const sortKey = (item) =>
  `${item.day} ${toInputTime(String(item.visittime || "").split(" – ")[0])}`;

const upcomingItems = (items) => {
  const today = dayKey(new Date());
  return items
    .filter((item) => item.visitdate && !isNaN(new Date(item.visitdate)))
    .map((item) => ({ ...item, day: dayKey(new Date(item.visitdate)) }))
    .filter((item) => item.day >= today)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
};

/** Homepage calendar: the next few events and visits, with shortcuts to add or view them */
export default function CalendarCard() {
  const { URI, user, role, subscription } = useAuth();
  const navigate = useNavigate();
  const isProjectPartner = role === "Project Partner";
  const userId = user?.id;
  const { locked } = getLockState(subscription, "/app/calendar", role);

  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading"); // loading | ready | error

  useEffect(() => {
    if (locked || !role) return;
    let cancelled = false;

    const getList = async (url) => {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    };

    const basePath = isProjectPartner
      ? "/project-partner"
      : role === "Territory Partner"
        ? "/territory-partner"
        : "/sales";

    setStatus("loading");
    Promise.all([
      getList(`${URI}${basePath}/calender/meetings`),
      // Events are stored against a project partner id, so only that role loads them
      isProjectPartner && userId
        ? getList(`${URI}/project-partner/event/all?projectPartnerId=${userId}`)
        : [],
    ])
      .then(([meetings, events]) => {
        if (cancelled) return;
        setItems(upcomingItems([...meetings, ...events.map(eventToCalendarItem)]));
        setStatus("ready");
      })
      .catch((err) => {
        console.error("CalendarCard:", err);
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [URI, userId, role, isProjectPartner, locked]);

  const today = dayKey(new Date());
  const todayCount = items.filter((item) => item.day === today).length;

  const subtitle = locked
    ? "Not included in your current plan"
    : status !== "ready"
      ? "Meetings, site visits and events"
      : todayCount
        ? `${todayCount} scheduled today`
        : "Nothing scheduled today";

  const renderBody = () => {
    if (locked) {
      return (
        <button
          type="button"
          onClick={() => navigate("/app/calendar")}
          className="w-full flex items-center justify-center gap-2 py-6 rounded-xl bg-gray-50 text-sm font-medium text-gray-500 hover:text-[#5323DC] cursor-pointer"
        >
          <FiLock size={15} />
          Unlock your calendar
        </button>
      );
    }

    if (status === "loading") {
      return (
        <div className="grid gap-3 md:grid-cols-3">
          {[...Array(MAX_ITEMS)].map((_, i) => (
            <div key={i} className="h-[68px] rounded-xl bg-gray-100 animate-pulse" />
          ))}
        </div>
      );
    }

    if (status === "error") {
      return (
        <p className="py-6 text-center text-sm text-gray-500">
          Couldn't load your schedule. Open the calendar to try again.
        </p>
      );
    }

    if (items.length === 0) {
      return (
        <div className="py-6 rounded-xl border border-dashed border-violet-200 bg-violet-50/40 text-center">
          <p className="text-sm font-semibold text-gray-800">No upcoming events</p>
          <p className="text-xs text-gray-500 mt-1">
            {isProjectPartner
              ? "Use Add Event to plan your next meeting or site visit."
              : "New meetings and site visits will show up here."}
          </p>
        </div>
      );
    }

    return (
      <ul className="grid gap-3 md:grid-cols-3">
        {items.slice(0, MAX_ITEMS).map((item, index) => {
          const date = new Date(item.visitdate);
          const isEvent = item.type === "event";
          // Only a project partner can open an event for editing
          const target =
            isEvent && isProjectPartner
              ? `/app/calendar/event/edit/${item.eventId}`
              : "/app/calendar";

          return (
            <li key={`${item.followupid ?? "item"}-${index}`} className="min-w-0">
              <button
                type="button"
                onClick={() => navigate(target)}
                className="w-full h-full flex items-center gap-3 p-3 rounded-xl border border-gray-100 text-left hover:border-violet-300 hover:bg-violet-50/40 transition-colors cursor-pointer"
              >
                <span
                  className={`w-12 h-12 shrink-0 rounded-xl flex flex-col items-center justify-center leading-none ${
                    item.day === today
                      ? "bg-[#5323DC] text-white"
                      : "bg-violet-50 text-[#5323DC]"
                  }`}
                >
                  <span className="text-lg font-bold">
                    {formatInTimeZone(date, IST, "d")}
                  </span>
                  <span className="text-[10px] font-semibold uppercase mt-1">
                    {formatInTimeZone(date, IST, "MMM")}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-gray-900">
                    {item.customer || "Site Visit"}
                  </span>
                  <span className="block truncate text-xs text-gray-500 mt-0.5">
                    {[item.day === today ? "Today" : null, item.visittime, item.remark]
                      .filter(Boolean)
                      .join(" • ")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section className="mx-4 bg-white rounded-2xl border border-gray-100 p-4 md:p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[linear-gradient(93.29deg,#5E23DC_5.34%,#8B5CF6_102.64%)] text-white flex items-center justify-center">
            <FiCalendar size={18} />
          </span>
          <div>
            <h2 className="text-base md:text-lg font-bold text-gray-900 leading-tight">
              Upcoming Schedule
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>
          </div>
        </div>

        {isProjectPartner && !locked && (
          <button
            type="button"
            onClick={() => navigate("/app/calendar/event/add")}
            className="w-full sm:w-auto order-last sm:order-none sm:ml-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#5323DC] text-white text-sm font-semibold shadow-md shadow-violet-200 active:scale-95 transition-all cursor-pointer"
          >
            <FiPlus size={16} />
            Add Event
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate("/app/calendar")}
          className="flex items-center gap-1 text-sm font-semibold text-[#5323DC] hover:underline cursor-pointer"
        >
          View all
          <FiChevronRight size={16} />
        </button>
      </div>

      {renderBody()}
    </section>
  );
}
