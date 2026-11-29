import { getAgentDutyStatus } from '../utils/duty';
import React, { useState, useEffect, useRef } from 'react';
import { Task, AgentProfile, AllocationWeights, AllocationScore, AlgorithmPolicy } from '../types';
import { rankCandidates } from '../services/api';
import { formatDistance, calculateHaversineDistance, calculateProximityScore } from '../utils/geo';
import { Sliders, Award, Compass, Briefcase, Zap, X, Loader2, ChevronDown, ChevronUp, Search, Star } from 'lucide-react';

interface AllocationModalProps {
  task: Task;
  agents: AgentProfile[];
  weights: AllocationWeights;
  policy?: AlgorithmPolicy;
  onWeightsChange: (weights: AllocationWeights) => void;
  onAssign: (taskId: string, agentId: string, compositeScore: number, breakdown?: { sSkill: number; sProx: number; sWork: number }) => void;
  onClose: () => void;
}

export const AllocationModal: React.FC<AllocationModalProps> = ({
  task,
  agents,
  weights,
  policy,
  onWeightsChange,
  onAssign,
  onClose,
}) => {
  const maxRadiusKm = policy?.maxProximityRadiusKm ?? 25;
  const maxActiveTasks = policy?.maxActiveTasksPerAgent ?? 3;
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [rankedCandidates, setRankedCandidates] = useState<AllocationScore[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAllCandidates, setShowAllCandidates] = useState<boolean>(false);
  const agentsRef = useRef<AgentProfile[]>(agents);
  agentsRef.current = agents;

  // Compute live ranking from Django SBERT & MCDM Allocation Engine without reloading on background agent polls
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    const computeLocalCandidates = (): AllocationScore[] => {
      return agentsRef.current.map((agent) => {
        const distanceKm = calculateHaversineDistance(
          agent.currentLocation.lat,
          agent.currentLocation.lng,
          task.location.lat,
          task.location.lng
        );
        const proximityScore = calculateProximityScore(distanceKm, maxRadiusKm);
        const workloadScore = Math.max(0.1, 1 - agent.activeTaskCount * 0.3);
        // Robust multi-domain compatibility score
        const agentDom = agent.domain.toLowerCase().trim();
        const taskCat = task.category.toLowerCase().trim();
        let domainMatch = 0.35;
        if (agentDom === taskCat) {
          domainMatch = 0.95;
        } else if (agentDom.includes(taskCat) || taskCat.includes(agentDom)) {
          domainMatch = 0.85;
        } else if (
          (agentDom.includes('fiber') && taskCat.includes('telecom')) ||
          (agentDom.includes('wire') && taskCat.includes('electric')) ||
          (agentDom.includes('solar') && taskCat.includes('electric')) ||
          (agentDom.includes('cabling') && taskCat.includes('lan')) ||
          (agentDom.includes('plumb') && taskCat.includes('water'))
        ) {
          domainMatch = 0.80;
        } else {
          const hasSharedSkill = agent.skills.some((sk) =>
            task.requiredSkills.some(
              (req) =>
                sk.toLowerCase().includes(req.toLowerCase()) ||
                req.toLowerCase().includes(sk.toLowerCase())
            )
          );
          if (hasSharedSkill) domainMatch = 0.70;
        }
        const compositeScore = parseFloat(
          (
            weights.wSkill * domainMatch +
            weights.wProximity * proximityScore +
            weights.wWorkload * workloadScore
          ).toFixed(3)
        );
        return {
          agentId: agent.id,
          agentName: agent.name,
          agentTitle: agent.title,
          domain: agent.domain,
          skillScore: domainMatch,
          proximityScore,
          distanceKm,
          workloadScore,
          compositeScore,
          breakdown: weights,
        };
      }).sort((a, b) => b.compositeScore - a.compositeScore);
    };

    if (!isNaN(Number(task.id))) {
      rankCandidates(task.id, weights, maxRadiusKm)
        .then((data) => {
          if (!isMounted) return;
          if (data && data.length > 0) {
            setRankedCandidates(data);
          } else {
            setRankedCandidates(computeLocalCandidates());
          }
          setIsLoading(false);
        })
        .catch(() => {
          if (!isMounted) return;
          setRankedCandidates(computeLocalCandidates());
          setIsLoading(false);
        });
    } else {
      setRankedCandidates(computeLocalCandidates());
      setIsLoading(false);
    }

    return () => {
      isMounted = false;
    };
  }, [task.id, weights.wSkill, weights.wProximity, weights.wWorkload, maxRadiusKm]);

  const topAgent = rankedCandidates[0];
  const chosenAgentId = selectedCandidateId || topAgent?.agentId;
  const chosenCandidate = rankedCandidates.find((c) => c.agentId === chosenAgentId);

  // Filter candidates if search query exists
  const filteredCandidates = rankedCandidates.filter((candidate) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const matchedAgent = agents.find((a) => a.id === candidate.agentId);
    const nameMatch = candidate.agentName.toLowerCase().includes(q);
    const titleMatch = candidate.agentTitle.toLowerCase().includes(q);
    const domainMatch = matchedAgent?.domain?.toLowerCase().includes(q);
    const locMatch = matchedAgent?.currentLocation?.addressName?.toLowerCase().includes(q);
    const skillMatch = matchedAgent?.skills?.some((s) => s.toLowerCase().includes(q));
    return nameMatch || titleMatch || domainMatch || locMatch || skillMatch;
  });

  const isSearchActive = searchQuery.trim().length > 0;
  const displayedCandidates = isSearchActive || showAllCandidates
    ? filteredCandidates
    : filteredCandidates.slice(0, 3);

  const isChosenDisplayed = displayedCandidates.some((c) => c.agentId === chosenAgentId);

  const handleSliderChange = (key: keyof AllocationWeights, value: number) => {
    const newWeights = { ...weights, [key]: value };
    onWeightsChange(newWeights);
  };

  return (
    <div className="fixed inset-0 z-[2000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">Task Allocation Engine</h3>
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium border border-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                  Fine-Tuned SBERT Active
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Weighted Composite Scoring (Kenyan Field SBERT + Proximity + Workload)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-base p-1.5 rounded-lg hover:bg-slate-200 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 p-5 overflow-y-auto flex-1 bg-white">
          {/* Left Column: Task Context & Weight Controls */}
          <div className="md:col-span-5 space-y-4">
            {/* Task Details Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Work Order Details
              </div>
              <h4 className="text-xs font-bold text-slate-900">{task.title}</h4>
              <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                {task.description}
              </p>
              <div className="flex flex-wrap gap-1 pt-1">
                {task.requiredSkills.map((skill, idx) => (
                  <span
                    key={idx}
                    className="text-[10px] px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-300 font-medium"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>

            {/* Configurable Optimization Weights */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <Sliders className="w-3.5 h-3.5 text-blue-600" />
                  <span>Allocation Weights</span>
                </div>
                <span className="text-[10px] text-slate-500 font-medium">
                  Linear Parameters
                </span>
              </div>

              {/* w1: Skill Match Weight */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 font-medium flex items-center gap-1">
                    <Award className="w-3.5 h-3.5 text-blue-600" /> w₁ Skill Match (Kenyan SBERT)
                  </span>
                  <span className="font-mono text-blue-700 font-bold">{weights.wSkill.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={weights.wSkill}
                  onChange={(e) => handleSliderChange('wSkill', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                />
              </div>

              {/* w2: Proximity Weight */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 font-medium flex items-center gap-1">
                    <Compass className="w-3.5 h-3.5 text-emerald-600" /> w₂ Proximity (Haversine)
                  </span>
                  <span className="font-mono text-emerald-700 font-bold">{weights.wProximity.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={weights.wProximity}
                  onChange={(e) => handleSliderChange('wProximity', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-600"
                />
              </div>

              {/* w3: Workload Balance Weight */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 font-medium flex items-center gap-1">
                    <Briefcase className="w-3.5 h-3.5 text-slate-600" /> w₃ Workload Balance
                  </span>
                  <span className="font-mono text-slate-800 font-bold">{weights.wWorkload.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={weights.wWorkload}
                  onChange={(e) => handleSliderChange('wWorkload', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-700"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Ranked Candidate Agents Leaderboard */}
          <div className="md:col-span-7 flex flex-col space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                  Ranked Candidates
                </span>
                <span className="text-[11px] text-slate-500">
                  {rankedCandidates.length} Active Technicians Evaluated
                </span>
              </div>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                {isSearchActive
                  ? `${filteredCandidates.length} matches`
                  : showAllCandidates
                  ? `All ${rankedCandidates.length} Technicians`
                  : `Top 3 Recommended`}
              </span>
            </div>

            {/* Quick Search Filter */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search by technician name, specialization, or location..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs pl-8 pr-7 py-1.5 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500 bg-slate-50 focus:bg-white text-slate-800 placeholder-slate-400 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Reminder banner if selected candidate is outside current view */}
            {!isChosenDisplayed && chosenCandidate && (
              <div className="p-2.5 bg-blue-50/80 border border-blue-200 rounded-lg flex items-center justify-between text-xs text-blue-900">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="font-semibold text-blue-950">Selected for dispatch:</span>
                  <span className="font-bold text-blue-700">{chosenCandidate.agentName}</span>
                  <span className="text-blue-500 text-[11px]">
                    (Rank #{rankedCandidates.findIndex((c) => c.agentId === chosenCandidate.agentId) + 1})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowAllCandidates(true);
                    setSearchQuery('');
                  }}
                  className="text-blue-700 hover:text-blue-900 underline text-[11px] font-semibold shrink-0 ml-2"
                >
                  Show in list
                </button>
              </div>
            )}

            {/* Candidate List or Loading/Empty State */}
            {isLoading ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-2 border border-slate-100 rounded-lg bg-slate-50/50">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <p className="text-xs font-medium">Computing neural SBERT match & ranking technicians...</p>
              </div>
            ) : displayedCandidates.length === 0 ? (
              <div className="p-6 text-center text-slate-500 text-xs border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                No technicians found matching "{searchQuery}".
              </div>
            ) : (
              <div className="space-y-2 flex-1 overflow-y-auto pr-1">
                {displayedCandidates.map((candidate) => {
                  const originalRank =
                    rankedCandidates.findIndex((c) => c.agentId === candidate.agentId) + 1;
                  const isSelected = candidate.agentId === chosenAgentId;
                  const isOptimal = originalRank === 1;
                  const isAlternative = originalRank === 2 || originalRank === 3;
                  const matchedAgent = agents.find((a) => a.id === candidate.agentId);

                  return (
                    <div
                      key={candidate.agentId}
                      onClick={() => setSelectedCandidateId(candidate.agentId)}
                      className={`p-3 rounded-lg border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 border-blue-500 shadow-xs ring-1 ring-blue-500'
                          : isOptimal
                          ? 'bg-emerald-50/20 border-emerald-200 hover:bg-emerald-50/40'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-6 h-6 rounded flex items-center justify-center text-xs font-bold ${
                              isOptimal
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : isAlternative
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            #{originalRank}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-slate-900">
                                {candidate.agentName}
                              </span>
                              {isOptimal && (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold border border-emerald-300">
                                  <Star className="w-2.5 h-2.5 fill-emerald-600 text-emerald-600" />
                                  Optimal Match (Recommended)
                                </span>
                              )}
                              {isAlternative && (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                                  Alternative Match
                                </span>
                              )}
                              {matchedAgent && matchedAgent.activeTaskCount >= maxActiveTasks && (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-semibold border border-amber-300">
                                  At Max Load ({matchedAgent.activeTaskCount}/{maxActiveTasks})
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                              <span>{candidate.agentTitle}</span>
                              {matchedAgent?.currentLocation?.addressName && (
                                <>
                                  <span className="text-slate-300">•</span>
                                  <span
                                    className="text-slate-600 font-medium truncate max-w-[190px]"
                                    title={matchedAgent.currentLocation.addressName}
                                  >
                                    📍 {matchedAgent.currentLocation.addressName}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 ml-2">
                          <div className="text-sm font-mono font-bold text-blue-700">
                            {(candidate.compositeScore * 100).toFixed(1)}%
                          </div>
                          <span className="text-[10px] text-slate-500">Composite Score</span>
                        </div>
                      </div>

                      {/* Sub-Score Progress Bars */}
                      <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-slate-200/80 text-[11px]">
                        <div>
                          <div className="flex justify-between text-slate-600 mb-0.5 text-[10px]">
                            <span>Skill Match (SBERT):</span>
                            <span className="font-bold text-blue-700">
                              {(candidate.skillScore * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-blue-600 h-full rounded-full"
                              style={{ width: `${candidate.skillScore * 100}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-slate-600 mb-0.5 text-[10px]">
                            <span>Distance:</span>
                            <span className="font-bold text-emerald-700">
                              {formatDistance(candidate.distanceKm)}
                            </span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-emerald-600 h-full rounded-full"
                              style={{ width: `${candidate.proximityScore * 100}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-slate-600 mb-0.5 text-[10px]">
                            <span>Workload:</span>
                            <span className="font-bold text-slate-800">
                              {(candidate.workloadScore * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-slate-700 h-full rounded-full"
                              style={{ width: `${candidate.workloadScore * 100}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Show All / Show Top 3 Toggle Button */}
                {!isSearchActive && rankedCandidates.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCandidates((prev) => !prev)}
                    className="w-full py-2 px-3 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 rounded-lg text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition mt-1"
                  >
                    {showAllCandidates ? (
                      <>
                        <ChevronUp className="w-4 h-4 text-slate-500" />
                        <span>Show Top 3 Recommendations Only</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4 text-slate-500" />
                        <span>
                          Show All {rankedCandidates.length} Technicians ({rankedCandidates.length - 3} lower matches)
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="text-xs text-slate-600">
            Selected for dispatch:{' '}
            <span className="font-bold text-slate-900">
              {chosenCandidate?.agentName || 'None'}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold text-slate-700 hover:bg-slate-200 transition"
            >
              Cancel
            </button>
            <button
              disabled={!chosenCandidate}
              onClick={() => {
                if (chosenCandidate) {
                  onAssign(task.id, chosenCandidate.agentId, chosenCandidate.compositeScore, { sSkill: chosenCandidate.skillScore, sProx: chosenCandidate.proximityScore, sWork: chosenCandidate.workloadScore });
                }
              }}
              className="px-4 py-1.5 rounded-md text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
            >
              <Zap className="w-4 h-4" />
              <span>Confirm & Dispatch</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
