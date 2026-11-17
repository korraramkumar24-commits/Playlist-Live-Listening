import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { queueApi } from '../api/queueApi';
import { getErrorMessage } from '../api/client';

export const useQueue = (roomId) =>
  useQuery({
    queryKey: ['queue', roomId],
    queryFn: () => queueApi.list(roomId),
    enabled: Boolean(roomId),
    select: (data) => data?.queue || [],
  });

const useQueueMutation = (mutationFn, successMessage) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_data, variables) => {
      client.invalidateQueries({ queryKey: ['queue', variables.roomId] });
      toast.success(successMessage);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
};

export const useAddQueueItem = () =>
  useQueueMutation(({ roomId, ...track }) => queueApi.add(roomId, track), 'Added to the queue');
export const useVoteQueueItem = () =>
  useQueueMutation(
    ({ roomId, itemId, value }) => queueApi.vote(roomId, itemId, value),
    'Vote counted'
  );
export const useRemoveQueueItem = () =>
  useQueueMutation(({ roomId, itemId }) => queueApi.remove(roomId, itemId), 'Removed from queue');
