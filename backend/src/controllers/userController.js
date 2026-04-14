import prisma from '../config/db.js';
import bcrypt from 'bcrypt';
import config from '../config/env.js';
import {
  clearOnlineActivity,
  getOnlineUsersCount,
  touchOnlineActivity
} from '../utils/onlineTracker.js';

export class UserController {
  static normalizeMonthKey(sourceDate) {
    if (!sourceDate) return null;

    const raw = String(sourceDate).trim();
    if (!raw) return null;

    if (/^\d{4}-\d{2}$/.test(raw)) {
      const month = Number(raw.slice(5));
      return month >= 1 && month <= 12 ? raw : null;
    }

    if (/^\d{4}-\d{1}$/.test(raw)) {
      const [year, monthRaw] = raw.split('-');
      const month = Number(monthRaw);
      if (month >= 1 && month <= 12) {
        return `${year}-${String(month).padStart(2, '0')}`;
      }
      return null;
    }

    const date = new Date(sourceDate);
    if (Number.isNaN(date.getTime())) return null;

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
      return null;
    }

    return `${year}-${String(month).padStart(2, '0')}`;
  }

  static parseRules(rules) {
    if (!rules) return {};
    if (typeof rules === 'object') return rules;

    try {
      return JSON.parse(rules);
    } catch {
      return {};
    }
  }

  static normalizeRoomCode(roomCode) {
    const normalized = String(roomCode || '').trim().toUpperCase();
    return /^[A-Z0-9]{6}$/.test(normalized) ? normalized : null;
  }

  static normalizeCategoryLabel(category) {
    return String(category || '').trim() || 'Не указана';
  }

  static getVisibility(rules) {
    const parsed = UserController.parseRules(rules);
    return parsed.visibility === 'private' ? 'private' : 'public';
  }

  static quizSearchRank(title, query) {
    const safeTitle = String(title || '').toLowerCase();
    const safeQuery = String(query || '').toLowerCase();
    if (!safeTitle || !safeQuery) return Number.POSITIVE_INFINITY;

    const index = safeTitle.indexOf(safeQuery);
    if (index === -1) return Number.POSITIVE_INFINITY;

    // Prefer full exact match, then startsWith, then earlier index and shorter title.
    if (safeTitle === safeQuery) return 0;
    if (safeTitle.startsWith(safeQuery)) return 10 + (safeTitle.length - safeQuery.length);
    return 100 + index * 10 + (safeTitle.length - safeQuery.length);
  }

  static async search(req, res, next) {
    try {
      const query = String(req.query.q || '').trim();

      if (!query) {
        return res.json({
          query: '',
          organizers: [],
          users: [],
          quizzes: [],
          individualQuizzes: []
        });
      }

      const exactLower = query.toLowerCase();

      const matchedUsers = await prisma.user.findMany({
        where: {
          role: 'participant',
          OR: [
            { name: query },
            { email: query }
          ]
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true
        },
        orderBy: {
          createdAt: 'desc'
        }
      });

      const matchedOrganizers = await prisma.user.findMany({
        where: {
          role: 'organizer',
          OR: [
            { name: query },
            { email: query }
          ]
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true
        },
        orderBy: {
          createdAt: 'desc'
        }
      });

      const users = matchedUsers.filter((item) => {
        const name = String(item.name || '').trim().toLowerCase();
        const email = String(item.email || '').trim().toLowerCase();
        return name === exactLower || email === exactLower;
      });

      const organizers = matchedOrganizers.filter((item) => {
        const name = String(item.name || '').trim().toLowerCase();
        const email = String(item.email || '').trim().toLowerCase();
        return name === exactLower || email === exactLower;
      });

      const publishedQuizzes = await prisma.quiz.findMany({
        where: {
          isPublished: true
        },
        select: {
          id: true,
          title: true,
          description: true,
          category: true,
          rules: true,
          organizer: {
            select: {
              id: true,
              name: true
            }
          },
          quizSessions: {
            select: {
              roomCode: true,
              status: true,
              createdAt: true
            }
          },
          createdAt: true
        }
      });

      const quizzes = publishedQuizzes
        .filter((quiz) => UserController.getVisibility(quiz.rules) === 'public')
        .map((quiz) => {
          const parsedRules = UserController.parseRules(quiz.rules);
          const quizMode = parsedRules.quizMode === 'individual' ? 'individual' : 'live';
          const rank = UserController.quizSearchRank(quiz.title, query);
          const sessions = Array.isArray(quiz.quizSessions) ? quiz.quizSessions : [];
          const latestSession = [...sessions].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )[0] || null;
          const activeSessions = (quiz.quizSessions || [])
            .map((session) => ({
              ...session,
              _normalizedRoomCode: UserController.normalizeRoomCode(session.roomCode)
            }))
            .filter(
              (session) =>
                (session.status === 'waiting' || session.status === 'active')
                && Boolean(session._normalizedRoomCode)
            );
          activeSessions.sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          const latestActiveSession = activeSessions[0] || null;
          const hasActiveRoom = activeSessions.length > 0;
          const hasFinishedSession = (quiz.quizSessions || []).some(
            (session) => session.status === 'finished'
          );
          const hasAnySession = (quiz.quizSessions || []).length > 0;

          // Group priority:
          // 0 - quiz has active/waiting room
          // 1 - quiz has no sessions yet (freshly published)
          // 2 - quiz has finished sessions and no active room
          // 3 - fallback
          const groupPriority = hasActiveRoom
            ? 0
            : (!hasAnySession ? 1 : (hasFinishedSession ? 2 : 3));

          return {
            ...quiz,
            _rank: rank,
            _groupPriority: groupPriority,
            _hasActiveRoom: hasActiveRoom,
            _activeRoomCode: latestActiveSession?._normalizedRoomCode || null,
            _canOpenPublicView: latestSession?.status === 'finished',
            _quizMode: quizMode
          };
        })
        .filter((quiz) => Number.isFinite(quiz._rank))
        .sort((a, b) => {
          if (a._groupPriority !== b._groupPriority) {
            return a._groupPriority - b._groupPriority;
          }
          if (a._rank !== b._rank) return a._rank - b._rank;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        })
        .map((quiz) => ({
          id: quiz.id,
          title: quiz.title,
          description: quiz.description,
          category: UserController.normalizeCategoryLabel(quiz.category),
          rules: quiz.rules,
          organizer: quiz.organizer,
          hasActiveRoom: Boolean(quiz._hasActiveRoom),
          activeRoomCode: quiz._activeRoomCode || null,
          canOpenPublicView: Boolean(quiz._canOpenPublicView),
          quizMode: quiz._quizMode,
          createdAt: quiz.createdAt
        }));

      const regularQuizzes = quizzes.filter((quiz) => quiz.quizMode !== 'individual');
      const individualQuizzes = quizzes.filter((quiz) => quiz.quizMode === 'individual');

      return res.json({
        query,
        organizers,
        users,
        quizzes: regularQuizzes,
        individualQuizzes
      });
    } catch (error) {
      next(error);
    }
  }

  static buildParticipantStats(results) {
    const safeResults = results || [];
    const total = safeResults.length;
    const totalScore = safeResults.reduce((sum, item) => sum + (item.finalScore || 0), 0);
    const avgScore = total > 0 ? Math.round((totalScore / total) * 100) / 100 : 0;
    const bestScore = safeResults.reduce((max, item) => Math.max(max, item.finalScore || 0), 0);

    const monthlyMap = new Map();
    safeResults.forEach((item) => {
      const sourceDate = item.createdAt || item.completedAt;
      const key = UserController.normalizeMonthKey(sourceDate);
      if (!key) return;
      monthlyMap.set(key, (monthlyMap.get(key) || 0) + 1);
    });

    const monthlyActivity = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => (a > b ? 1 : -1))
      .map(([month, count]) => ({ month, count }));

    return {
      totalParticipations: total,
      totalScore,
      averageScore: avgScore,
      bestScore,
      monthlyActivity
    };
  }

  static buildOrganizerStats(quizzes) {
    const safeQuizzes = quizzes || [];
    const publicQuizzes = safeQuizzes.filter((quiz) => UserController.getVisibility(quiz.rules) === 'public');
    const sessions = publicQuizzes.flatMap((quiz) => quiz.quizSessions || []);
    const totalSessions = sessions.length;
    const finishedSessions = sessions.filter((session) => session.status === 'finished').length;

    const totalParticipants = sessions.reduce(
      (sum, session) => sum + (session._count?.participants || 0),
      0
    );

    const monthlyMap = new Map();
    sessions.forEach((session) => {
      const key = UserController.normalizeMonthKey(session.createdAt);
      if (!key) return;
      monthlyMap.set(key, (monthlyMap.get(key) || 0) + 1);
    });

    const monthlySessions = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => (a > b ? 1 : -1))
      .map(([month, count]) => ({ month, count }));

    return {
      totalQuizzes: safeQuizzes.length,
      totalPublicQuizzes: publicQuizzes.length,
      totalSessions,
      finishedSessions,
      totalParticipants,
      avgParticipantsPerSession: totalSessions > 0 ? Math.round((totalParticipants / totalSessions) * 100) / 100 : 0,
      monthlySessions
    };
  }

  static async getProfileById(req, res, next) {
    try {
      const { userId } = req.params;
      const viewerId = req.userId || null;
      const isSelf = viewerId === userId;

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true
        }
      });

      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (user.role === 'participant') {
        const results = await prisma.quizResult.findMany({
          where: {
            userId
          },
          include: {
            participant: {
              select: {
                id: true,
                nickname: true
              }
            },
            session: {
              select: {
                id: true,
                roomCode: true,
                createdAt: true,
                finishedAt: true,
                quiz: {
                  select: {
                    id: true,
                    title: true,
                    category: true,
                    rules: true,
                    isPublished: true,
                    organizer: {
                      select: {
                        id: true,
                        name: true
                      }
                    }
                  }
                }
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        });

        const mapped = results.map((item) => {
          const visibility = UserController.getVisibility(item.session?.quiz?.rules);
          return {
            resultId: item.id,
            sessionId: item.session?.id,
            roomCode: item.session?.roomCode,
            quizId: item.session?.quiz?.id,
            quizTitle: item.session?.quiz?.title,
            category: item.session?.quiz?.category || '',
            organizer: item.session?.quiz?.organizer || null,
            visibility,
            nickname: item.participant?.nickname || null,
            finalScore: item.finalScore,
            rank: item.rank,
            completedAt: item.createdAt,
            isPublished: Boolean(item.session?.quiz?.isPublished)
          };
        });

        const publicParticipations = mapped.filter((item) => item.visibility === 'public');
        const privateParticipations = mapped.filter((item) => item.visibility === 'private');

        const publicQuizzes = publicParticipations.map((item) => ({
          id: item.quizId,
          title: item.quizTitle,
          description: null,
          category: item.category || '',
          organizer: item.organizer,
          reviewSessionId: item.sessionId,
          myLastSessionId: item.sessionId,
          myLastNickname: item.nickname
        }));

        return res.json({
          profile: {
            id: user.id,
            name: user.name,
            role: user.role,
            createdAt: user.createdAt,
            email: isSelf ? user.email : null
          },
          permissions: {
            isSelf
          },
          stats: UserController.buildParticipantStats(mapped),
          publicData: {
            publicQuizzes,
            publicParticipations
          },
          privateData: isSelf
            ? {
                privateQuizzes: privateParticipations
              }
            : null
        });
      }

      const quizzes = await prisma.quiz.findMany({
        where: { organizerId: userId },
        include: {
          quizSessions: {
            select: {
              id: true,
              roomCode: true,
              status: true,
              createdAt: true,
              finishedAt: true,
              _count: {
                select: {
                  participants: true
                }
              }
            },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const publicQuizzes = quizzes
        .filter((quiz) => UserController.getVisibility(quiz.rules) === 'public')
        .map((quiz) => {
          const finishedSessions = (quiz.quizSessions || []).filter(
            (session) => session.status === 'finished' && session.finishedAt
          );
          const latestFinishedSession = finishedSessions[0] || null;

          return {
            reviewSessionId: latestFinishedSession?.id || null,
            id: quiz.id,
            title: quiz.title,
            description: quiz.description,
            category: quiz.category || '',
            createdAt: quiz.createdAt,
            sessionsCount: finishedSessions.length
          };
        })
        .filter((quiz) => Boolean(quiz.reviewSessionId));

      const privateQuizzes = quizzes
        .filter((quiz) => UserController.getVisibility(quiz.rules) === 'private')
        .map((quiz) => {
          const finishedSessions = (quiz.quizSessions || []).filter(
            (session) => session.status === 'finished' && session.finishedAt
          );
          const latestFinishedSession = finishedSessions[0] || null;

          return {
            reviewSessionId: latestFinishedSession?.id || null,
            id: quiz.id,
            title: quiz.title,
            description: quiz.description,
            category: quiz.category || '',
            createdAt: quiz.createdAt,
            sessionsCount: finishedSessions.length
          };
        })
        .filter((quiz) => Boolean(quiz.reviewSessionId));

      return res.json({
        profile: {
          id: user.id,
          name: user.name,
          role: user.role,
          createdAt: user.createdAt,
          email: isSelf ? user.email : null
        },
        permissions: {
          isSelf
        },
        stats: UserController.buildOrganizerStats(quizzes),
        publicData: {
          publicQuizzes
        },
        privateData: isSelf
          ? {
              privateQuizzes
            }
          : null
      });
    } catch (error) {
      next(error);
    }
  }

  static async getMyProfile(req, res, next) {
    try {
      req.params.userId = req.userId;
      return UserController.getProfileById(req, res, next);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get user statistics
   */
  static async getUserStats(req, res, next) {
    try {
      const stats = await prisma.user.findUnique({
        where: { id: req.userId },
        include: {
          _count: {
            select: {
              quizzes: true,
              quizSessions: true
            }
          }
        }
      });

      if (!stats) {
        return res.status(404).json({ error: 'User not found' });
      }

      res.json({
        id: stats.id,
        name: stats.name,
        email: stats.email,
        role: stats.role,
        quizzesCreated: stats._count.quizzes,
        sessionsHosted: stats._count.quizSessions
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get public platform statistics for home page widgets
   */
  static async getPublicPlatformStats(req, res, next) {
    try {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);

      const [quizzesCreated, testsCompleted, monthlyActiveUsers, averageResultAgg, publishedQuizzes] = await Promise.all([
        prisma.quiz.count(),
        prisma.quizResult.count(),
        prisma.quizResult.groupBy({
          by: ['userId'],
          where: {
            createdAt: {
              gte: monthStart
            }
          }
        }),
        prisma.quizResult.aggregate({
          _avg: {
            finalScore: true
          }
        }),
        prisma.quiz.findMany({
          where: {
            isPublished: true
          },
          select: {
            id: true,
            title: true,
            description: true,
            category: true,
            rules: true,
            createdAt: true,
            organizer: {
              select: {
                id: true,
                name: true
              }
            },
            quizSessions: {
              select: {
                status: true,
                roomCode: true,
                createdAt: true,
                _count: {
                  select: {
                    quizResults: true
                  }
                }
              }
            }
          }
        })
      ]);

      const activeUsers = Array.isArray(monthlyActiveUsers) ? monthlyActiveUsers.length : 0;
      const connectedClientsCount = Number(req.app?.locals?.io?.engine?.clientsCount || 0);
      const visitorsOnline = getOnlineUsersCount();
      const onlineUsers = Math.max(
        Number.isFinite(connectedClientsCount) ? connectedClientsCount : 0,
        Number(visitorsOnline || 0)
      );
      const averageResult = Number(averageResultAgg?._avg?.finalScore || 0);

      const popularIndividualQuizzes = (publishedQuizzes || [])
        .filter((quiz) => {
          const visibility = UserController.getVisibility(quiz.rules);
          const parsedRules = UserController.parseRules(quiz.rules);
          const mode = parsedRules.quizMode === 'individual' ? 'individual' : 'live';
          return visibility === 'public' && mode === 'individual';
        })
        .map((quiz) => {
          const sessions = Array.isArray(quiz.quizSessions) ? quiz.quizSessions : [];
          const completedCount = sessions.reduce(
            (sum, session) => sum + Number(session?._count?.quizResults || 0),
            0
          );
          const activeSession = sessions
            .map((session) => ({
              ...session,
              _normalizedRoomCode: UserController.normalizeRoomCode(session.roomCode)
            }))
            .filter(
              (session) =>
                (session.status === 'waiting' || session.status === 'active')
                && Boolean(session._normalizedRoomCode)
            )
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] || null;

          return {
            id: quiz.id,
            title: quiz.title,
            description: quiz.description,
              category: UserController.normalizeCategoryLabel(quiz.category),
            organizer: quiz.organizer,
            completedCount,
            activeRoomCode: activeSession?._normalizedRoomCode || null,
            createdAt: quiz.createdAt
          };
        })
        .filter((quiz) => Boolean(quiz.activeRoomCode))
        .sort((a, b) => {
          if (b.completedCount !== a.completedCount) {
            return b.completedCount - a.completedCount;
          }

          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        })
        .slice(0, 5);

      res.json({
        onlineUsers,
        activeUsers,
        quizzesCreated,
        testsCompleted,
        averageResult: Math.round(averageResult * 10) / 10,
        popularIndividualQuizzes
      });
    } catch (error) {
      next(error);
    }
  }

  static async pingPresence(req, res, next) {
    try {
      touchOnlineActivity(req);
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  }

  static async leavePresence(req, res, next) {
    try {
      clearOnlineActivity(req);
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get participation history (for participants)
   */
  static async getParticipationHistory(req, res, next) {
    try {
      const history = await prisma.quizResult.findMany({
        where: {
          userId: req.userId
        },
        include: {
          session: {
            include: {
              quiz: {
                select: {
                  id: true,
                  title: true,
                  description: true,
                  rules: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      res.json(history.map(result => ({
        id: result.id,
        quiz: {
          id: result.session.quiz.id,
          title: result.session.quiz.title,
          description: result.session.quiz.description
        },
        visibility: UserController.getVisibility(result.session.quiz.rules),
        mode: result.session.mode === 'individual' ? 'individual' : 'live',
        status: result.session.status,
        finalScore: result.finalScore,
        rank: result.rank,
        completedAt: result.createdAt,
        session: {
          id: result.session.id,
          roomCode: result.session.roomCode
        }
      })));
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get organizer history (for organizers)
   */
  static async getOrganizerHistory(req, res, next) {
    try {
      const sessions = await prisma.quizSession.findMany({
        where: {
          organizerId: req.userId,
          status: 'finished',
          finishedAt: {
            not: null
          }
        },
        include: {
          quiz: {
            select: {
              id: true,
              title: true,
              description: true,
              rules: true
            }
          },
          participants: {
            select: {
              id: true,
              userId: true,
              nickname: true
            }
          },
          quizResults: {
            select: { id: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      res.json(sessions.map(session => ({
        id: session.id,
        roomCode: session.roomCode,
        quiz: {
          id: session.quiz.id,
          title: session.quiz.title,
          description: session.quiz.description
        },
        visibility: UserController.getVisibility(session.quiz.rules),
        mode: session.mode === 'individual' ? 'individual' : 'live',
        status: session.status,
        participantCount: session.participants.filter((participant) => {
          if (participant.userId && participant.userId === req.userId) {
            return false;
          }

          return participant.nickname !== 'Host';
        }).length,
        resultCount: session.quizResults.length,
        createdAt: session.createdAt,
        startedAt: session.startedAt,
        finishedAt: session.finishedAt
      })));
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update user profile
   */
  static async updateProfile(req, res, next) {
    try {
      const { name } = req.body;

      if (!name) {
        return res.status(400).json({ error: 'Name is required' });
      }

      const user = await prisma.user.update({
        where: { id: req.userId },
        data: { name },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true
        }
      });

      res.json(user);
    } catch (error) {
      next(error);
    }
  }

  static async updateMyProfile(req, res, next) {
    try {
      const { name } = req.body;
      if (!String(name || '').trim()) {
        return res.status(400).json({ error: 'Name is required' });
      }

      const user = await prisma.user.update({
        where: { id: req.userId },
        data: {
          name: String(name).trim()
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true
        }
      });

      res.json(user);
    } catch (error) {
      next(error);
    }
  }

  static async changeMyPassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body;

      if (!currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({ error: 'All password fields are required' });
      }

      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'Password confirmation does not match' });
      }

      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters' });
      }

      const user = await prisma.user.findUnique({ where: { id: req.userId } });
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const isCurrentValid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isCurrentValid) {
        return res.status(403).json({ error: 'Current password is incorrect' });
      }

      const passwordHash = await bcrypt.hash(newPassword, config.bcryptRounds);
      await prisma.user.update({
        where: { id: req.userId },
        data: { passwordHash }
      });

      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }
}

export default UserController;
